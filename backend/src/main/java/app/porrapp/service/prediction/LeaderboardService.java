package app.porrapp.service.prediction;

import app.porrapp.service.league.PaymentRule;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.Prediction;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.MatchPrediction;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.SurvivorSpentLifeRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.model.Membership;
import app.porrapp.util.TextSanitizer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** Clasificación de una liga: puntos del cuadro y de las jornadas, guardados en cada porra. */
@Service
@RequiredArgsConstructor
@Slf4j
public class LeaderboardService {

    private final PredictionRepository predictionRepository;
    private final MatchRepository matchRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final MembershipRepository membershipRepository;
    private final EditionRepository editionRepository;
    private final PredictionScorer predictionScorer;
    private final SurvivorSpentLifeRepository spentLifeRepository;

    /** Clasificación: más puntos, quien sigue vivo en superviviente, más puntos por partido, nombre. */
    private static final Comparator<ParticipantScoreDTO> LEADERBOARD_ORDER = Comparator
            .comparingInt(ParticipantScoreDTO::getTotal).reversed()
            .thenComparing(ParticipantScoreDTO::isEliminated)
            .thenComparing(Comparator.comparingInt(ParticipantScoreDTO::getMatchPoints).reversed())
            .thenComparing(score -> score.getName() != null ? score.getName() : "", String.CASE_INSENSITIVE_ORDER);

    @Cacheable(value = "leaderboard", key = "#groupId != null ? #groupId : 0L", sync = true)
    @Transactional
    public List<ParticipantScoreDTO> getLeaderboard(Long groupId) {
        List<Prediction> groupPredictions = groupId != null
                ? predictionRepository.findByEditionLeagueIdWithUserAndEdition(groupId)
                : predictionRepository.findAllWithUserAndEdition();

        Map<Long, String> membershipPayment = getMembershipPaymentStatus(groupId, groupPredictions);
        // Los puntos guardados siguen valiendo hasta que algo los invalida (score_calculated_at a null):
        // solo se recalculan esas porras, para que guardar una predicción no obligue a puntuar toda la liga.
        List<ParticipantScoreDTO> leaderboard = new ArrayList<>(groupPredictions.size());
        List<Prediction> stale = new ArrayList<>();
        for (Prediction pred : groupPredictions) {
            if (pred.getScoreCalculatedAt() != null && !losesLivesByTheClock(pred.getEdition())) {
                leaderboard.add(materializedScore(pred, membershipPayment));
            } else {
                stale.add(pred);
            }
        }

        PredictionScorer.Run run = predictionScorer.start();
        if (!stale.isEmpty()) leaderboard.addAll(recalculate(run, stale, membershipPayment));
        Instant nextLock = addLeagueMembersWithoutPredictions(groupId, leaderboard, membershipPayment);
        leaderboard.sort(LEADERBOARD_ORDER);
        Instant validUntil = Stream.of(Optional.ofNullable(run.nextSurvivorLock()), Optional.ofNullable(nextLock))
                .flatMap(Optional::stream).min(Comparator.naturalOrder()).orElse(null);
        return validUntil == null ? leaderboard : new UntilNextLock(leaderboard, validUntil);
    }

    /**
     * Superviviente por días, por jornadas o con margen: quien no eligió cae al cerrarse, sin que cambie ningún
     * partido que avise.
     */
    private static boolean losesLivesByTheClock(Edition edition) {
        return edition != null && edition.getPoolFormat() == PoolFormat.SURVIVOR
                && (MatchdayLock.needsWholeCalendar(edition) || edition.getLockOffsetMinutes() > 0);
    }

    /** Clasificación con supervivientes: guardada, solo vale hasta el siguiente cierre, que puede eliminar a alguien. */
    static final class UntilNextLock extends ArrayList<ParticipantScoreDTO> {
        private final transient Instant validUntil;

        UntilNextLock(List<ParticipantScoreDTO> rows, Instant validUntil) {
            super(rows);
            this.validUntil = validUntil;
        }
    }

    /** Cuánto se guarda una clasificación: {@code usual} o, con supervivientes, como mucho hasta el siguiente cierre. */
    public static Duration cacheFor(Object rows, Duration usual, Instant now) {
        if (!(rows instanceof UntilNextLock survivors)) return usual;
        Duration left = Duration.between(now, survivors.validUntil);
        if (left.isNegative()) return Duration.ZERO;
        return left.compareTo(usual) < 0 ? left : usual;
    }

    /** Puntúa de nuevo esas porras, guarda sus puntos y devuelve sus filas; las que no tienen nada no salen. */
    private List<ParticipantScoreDTO> recalculate(PredictionScorer.Run run, List<Prediction> stale, Map<Long, String> membershipPayment) {
        Map<Long, List<MatchPrediction>> matchPredsByPrediction = matchPredictionsByPrediction(stale);
        List<ParticipantScoreDTO> rows = new ArrayList<>(stale.size());
        Map<Long, ParticipantScoreDTO> toUpdate = new HashMap<>();
        // La versión leída antes de calcular: si algo invalida la porra entretanto, sus puntos no se guardan.
        Map<Long, Long> versions = new HashMap<>();
        // Porras supervivientes: además de los puntos se guarda si ya han caído.
        Set<Long> survivorIds = new HashSet<>();
        for (Prediction pred : stale) {
            List<MatchPrediction> matchPreds = matchPredsByPrediction.getOrDefault(pred.getId(), List.of());
            if (!run.hasSomethingToScore(pred, matchPreds)) continue;
            ParticipantScoreDTO score = run.score(pred, matchPreds);
            score.setPending(isPaymentPending(pred, membershipPayment));
            rows.add(score);
            if (pred.getId() == null) continue;
            toUpdate.put(pred.getId(), score);
            versions.put(pred.getId(), pred.getScoreVersion());
            if (pred.getEdition() != null && pred.getEdition().getPoolFormat() == PoolFormat.SURVIVOR) {
                survivorIds.add(pred.getId());
            }
        }
        try {
            // Solo columnas de puntos: un saveAll de la entidad entera pisaría una predicción guardada a la vez.
            Instant now = Instant.now();
            toUpdate.forEach((id, score) -> predictionRepository.saveCalculatedScore(id, versions.get(id), score.getTotal(),
                    score.getR1(), score.getR32(), score.getR16(), score.getQf(), score.getSf(),
                    score.getFinals(), score.getScorer(), score.getMatchPoints(), score.getStandings(), now));
            survivorIds.forEach(id -> predictionRepository.saveSurvivorEliminated(id, versions.get(id),
                    toUpdate.get(id).isEliminated()));
        } catch (Exception e) {
            log.warn("Could not save materialized prediction scores: {}", e.getMessage());
        }
        return rows;
    }

    /** Fila de la clasificación con los puntos ya guardados de la porra. */
    private ParticipantScoreDTO materializedScore(Prediction pred, Map<Long, String> membershipPayment) {
        return ParticipantScoreDTO.builder()
                .id(pred.getId())
                .userId(pred.getUser() != null ? pred.getUser().getId() : null)
                .name(TextSanitizer.fixParticipantName(pred.getParticipantName()))
                .predictionName(pred.getPredictionName())
                .avatarUrl(pred.getUser() != null ? pred.getUser().getAvatarUrl() : null)
                .pending(isPaymentPending(pred, membershipPayment))
                .total(pred.getTotalPoints() != null ? pred.getTotalPoints() : 0)
                .r1(pred.getR1Points() != null ? pred.getR1Points() : 0)
                .r32(pred.getR32Points() != null ? pred.getR32Points() : 0)
                .r16(pred.getR16Points() != null ? pred.getR16Points() : 0)
                .qf(pred.getQfPoints() != null ? pred.getQfPoints() : 0)
                .sf(pred.getSfPoints() != null ? pred.getSfPoints() : 0)
                .finals(pred.getFinalsPoints() != null ? pred.getFinalsPoints() : 0)
                .scorer(pred.getScorerPoints() != null ? pred.getScorerPoints() : 0)
                .matchPoints(pred.getMatchPoints() != null ? pred.getMatchPoints() : 0)
                .standings(pred.getStandingsPoints() != null ? pred.getStandingsPoints() : 0)
                .eliminated(pred.isSurvivorEliminated())
                .log(new ArrayList<>())
                .exactMatches(new HashMap<>())
                .passedTeams(new HashMap<>())
                .build();
    }

    /** Una sola consulta para los pronósticos por partido de todas las porras de la clasificación. */
    private Map<Long, List<MatchPrediction>> matchPredictionsByPrediction(List<Prediction> predictions) {
        List<Long> ids = predictions.stream().map(Prediction::getId).filter(Objects::nonNull).toList();
        if (ids.isEmpty()) return Map.of();
        return matchPredictionRepository.findWithMatchByPredictionIdIn(ids).stream()
                .collect(Collectors.groupingBy(mp -> mp.getPrediction().getId()));
    }

    /**
     * Estado de pago por usuario, o null si la liga no cobra cuota (nadie queda pendiente). Ver
     * {@link PaymentRule}.
     */
    private Map<Long, String> getMembershipPaymentStatus(Long groupId, List<Prediction> predictions) {
        if (groupId == null) return null;
        List<Membership> memberships = membershipRepository.findByLeagueId(groupId);
        // La liga sale de sus miembros o, si no tiene, de sus predicciones.
        League league = memberships.stream().map(Membership::getLeague).filter(Objects::nonNull)
                .findFirst()
                .orElseGet(() -> predictions.stream().map(Prediction::getEdition).filter(Objects::nonNull)
                        .map(Edition::getLeague).filter(Objects::nonNull).findFirst().orElse(null));
        if (!PaymentRule.charges(league)) return null;
        Map<Long, String> statuses = new HashMap<>();
        for (Membership membership : memberships) {
            if (membership.getUser() == null || membership.getUser().getId() == null) continue;
            statuses.put(membership.getUser().getId(),
                    membership.getPaymentStatus() != null ? membership.getPaymentStatus() : "PENDING");
        }
        return statuses;
    }

    private boolean isPaymentPending(Prediction pred, Map<Long, String> membershipPayment) {
        if (membershipPayment == null) return false;
        Long userId = pred.getUser() != null ? pred.getUser().getId() : null;
        String status = userId == null ? null : membershipPayment.get(userId);
        // La liga ya cobra (si no, el mapa sería null): decide el miembro y, si no lo es, la predicción.
        if (status != null) return !PaymentRule.PAID.equalsIgnoreCase(status);
        return !Boolean.TRUE.equals(pred.getPaid());
    }

    /** Devuelve el siguiente cierre si ha hecho falta mirar quién sigue vivo; si no, null. */
    private Instant addLeagueMembersWithoutPredictions(Long groupId, List<ParticipantScoreDTO> leaderboard,
            Map<Long, String> membershipPayment) {
        if (groupId == null) return null;
        // Superviviente: quien no ha elegido nunca también cae en cuanto se le pasa una jornada.
        Edition survivorEdition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE")
                .filter(edition -> edition.getPoolFormat() == PoolFormat.SURVIVOR)
                .orElse(null);
        SurvivorStandings survivors = new SurvivorStandings(matchRepository, membershipRepository, spentLifeRepository);

        Set<Long> representedUserIds = new HashSet<>();
        for (ParticipantScoreDTO score : leaderboard) {
            if (score.getUserId() != null) representedUserIds.add(score.getUserId());
        }

        for (Membership membership : membershipRepository.findByLeagueId(groupId)) {
            if (membership.getUser() == null || membership.getUser().getId() == null) continue;
            var user = membership.getUser();
            if (user.getParticipantName() == null || user.getParticipantName().equalsIgnoreCase("Admin")) continue;
            if (!representedUserIds.add(user.getId())) continue;

            leaderboard.add(ParticipantScoreDTO.builder()
                    .id(null)
                    .userId(user.getId())
                    .name(TextSanitizer.fixParticipantName(user.getParticipantName()))
                    .avatarUrl(user.getAvatarUrl())
                    .predictionName("")
                    // Mismo criterio que en Administrar: con cuota, quien no ha pagado sale pendiente.
                    .pending(membershipPayment != null && !PaymentRule.PAID
                            .equalsIgnoreCase(membership.getPaymentStatus()))
                    .r1(0).r32(0).r16(0).qf(0).sf(0).finals(0).scorer(0).matchPoints(0).standings(0).total(0)
                    .eliminated(survivorEdition != null
                            && survivors.of(survivorEdition, user.getId(), null, List.of()).eliminated())
                    .log(new ArrayList<>())
                    .exactMatches(new HashMap<>())
                    .passedTeams(new HashMap<>())
                    .build());
        }
        return survivors.nextLock();
    }

    /**
     * Registro de puntos de cada porra de la liga (id de la porra -> entradas), calculado entero: la
     * clasificación guardada solo tiene los totales, no el detalle. La clave incluye los totales de la
     * clasificación ({@code fingerprint}), así que en cuanto cambia un punto se vuelve a calcular.
     */
    @Cacheable(value = "leaderboardLogs", key = "#groupId + ':' + #fingerprint", sync = true)
    @Transactional(readOnly = true)
    public Map<Long, List<ParticipantScoreDTO.LogEntry>> getLeaderboardLogs(Long groupId, String fingerprint) {
        if (groupId == null) return Map.of();
        List<Prediction> predictions = predictionRepository.findByEditionLeagueIdWithUserAndEdition(groupId);
        Map<Long, List<MatchPrediction>> matchPredsByPrediction = matchPredictionsByPrediction(predictions);
        PredictionScorer.Run run = predictionScorer.start();
        Map<Long, List<ParticipantScoreDTO.LogEntry>> logs = new LinkedHashMap<>();
        for (Prediction pred : predictions) {
            if (pred.getId() == null) continue;
            ParticipantScoreDTO score = run.score(pred, matchPredsByPrediction.getOrDefault(pred.getId(), List.of()));
            logs.put(pred.getId(), score.getLog() != null ? List.copyOf(score.getLog()) : List.of());
        }
        return logs;
    }

    /** Huella de los puntos de una clasificación: cambia en cuanto cambia el total de alguna porra. */
    public static String fingerprint(List<ParticipantScoreDTO> rows) {
        StringBuilder key = new StringBuilder();
        for (ParticipantScoreDTO row : rows) {
            if (row.getId() == null) continue;
            key.append(row.getId()).append('=').append(row.getTotal()).append('/').append(row.getMatchPoints())
                    .append(row.isEliminated() ? 'x' : '-').append(',');
        }
        return rows.size() + "-" + Integer.toHexString(key.toString().hashCode()) + "-" + key.length();
    }

    @Transactional(readOnly = true)
    public ParticipantScoreDTO calculateScoreForPrediction(Long predictionId) {
        if (predictionId == null) return null;
        Prediction pred = predictionRepository.findById(predictionId).orElse(null);
        if (pred == null) return null;

        ParticipantScoreDTO score = predictionScorer.start().score(pred,
                matchPredictionRepository.findWithMatchByPredictionIdIn(List.of(pred.getId())));
        League league = pred.getEdition() != null ? pred.getEdition().getLeague() : null;
        String membershipStatus = league == null || pred.getUser() == null ? null
                : membershipRepository.findById(new Membership.MembershipId(pred.getUser().getId(), league.getId()))
                        .map(m -> m.getPaymentStatus() != null ? m.getPaymentStatus() : "PENDING").orElse(null);
        score.setPending(PaymentRule.pending(league, membershipStatus, pred.getPaid()));
        return score;
    }
}
