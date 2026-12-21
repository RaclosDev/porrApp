package app.porrapp.service.prediction;

import app.porrapp.service.league.LeagueClosure;
import app.porrapp.service.tournament.OfficialResultsService;
import app.porrapp.service.tournament.TopScorerService;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.dto.MatchdayPointsDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.TopScorerDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.Prediction;
import app.porrapp.model.ScorerPick;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.ScorerPickRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.model.Membership;
import app.porrapp.util.LateMatches;
import app.porrapp.util.MatchRound;
import app.porrapp.scoring.CalculationContext;
import app.porrapp.scoring.ScorerChoice;
import app.porrapp.scoring.TopScorerAward;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.scoring.ScoringStrategy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

/** Clasificación de una liga: puntos del cuadro y de las jornadas, guardados en cada porra. */
@Service
@RequiredArgsConstructor
@Slf4j
public class LeaderboardService {

    private final PredictionRepository predictionRepository;
    private final TopScorerService topScorerService;
    private final MatchRepository matchRepository;
    private final OfficialResultsService officialResultsService;
    /** Estrategia base: cada edición puntúa con ella y sus propias reglas ({@link ScoringStrategy#withRules}). */
    private final ScoringStrategy scoringStrategy;
    private final MatchPredictionRepository matchPredictionRepository;
    private final MembershipRepository membershipRepository;
    private final EditionRepository editionRepository;
    private final CustomBracketScoringService customBracketScoringService;
    private final MatchSelectionService matchSelectionService;
    private final ScorerPickRepository scorerPickRepository;
    private final LeagueClosure leagueClosure;
    private final SeasonStandingsService seasonStandingsService;

    /** Clasificación: más puntos, quien sigue vivo en superviviente, más puntos por partido, nombre. */
    private static final Comparator<ParticipantScoreDTO> LEADERBOARD_ORDER = Comparator
            .comparingInt(ParticipantScoreDTO::getTotal).reversed()
            .thenComparing(ParticipantScoreDTO::isEliminated)
            .thenComparing(Comparator.comparingInt(ParticipantScoreDTO::getMatchPoints).reversed())
            .thenComparing(score -> score.getName() != null ? score.getName() : "", String.CASE_INSENSITIVE_ORDER);

    @Cacheable(value = "leaderboard", key = "#groupId != null ? #groupId : 0L", sync = true)
    @org.springframework.transaction.annotation.Transactional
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
            if (pred.getScoreCalculatedAt() != null) {
                leaderboard.add(materializedScore(pred, membershipPayment));
            } else {
                stale.add(pred);
            }
        }

        if (!stale.isEmpty()) {
            TournamentResults tournaments = new TournamentResults();

            Map<Long, List<MatchPrediction>> matchPredsByPrediction = matchPredictionsByPrediction(stale);
            SurvivorContext survivors = new SurvivorContext();
            // Una estrategia por juego de reglas: en la clasificación global conviven ediciones con reglas distintas.
            Map<String, ScoringStrategy> strategiesByRules = new HashMap<>();

            Map<Long, ParticipantScoreDTO> toUpdate = new HashMap<>();
            // Porras supervivientes: además de los puntos se guarda si ya han caído.
            Set<Long> survivorIds = new HashSet<>();
            for (Prediction pred : stale) {
                List<MatchPrediction> matchPreds = matchPredsByPrediction.getOrDefault(pred.getId(), List.of());
                // Sin cuadro ni pronósticos no hay nada que puntuar, salvo que haya elegido el pichichi aparte.
                if (pred.getBracketData() == null && matchPreds.isEmpty()
                        && !tournaments.hasStandaloneScorer(pred)) continue;

                ScoringRuleSet effectiveRules = ScoringRuleSet.effectiveForEdition(pred.getEdition());
                ScoringStrategy strategy = strategiesByRules.computeIfAbsent(effectiveRules.toJson(),
                        json -> scoringStrategy.withRules(effectiveRules));
                ParticipantScoreDTO score = scorePrediction(pred, matchPreds, tournaments, strategy, survivors);
                score.setPending(isPaymentPending(pred, membershipPayment));
                leaderboard.add(score);
                if (pred.getId() != null) {
                    toUpdate.put(pred.getId(), score);
                    if (pred.getEdition() != null
                            && pred.getEdition().getPoolFormat() == app.porrapp.model.PoolFormat.SURVIVOR) {
                        survivorIds.add(pred.getId());
                    }
                }
            }

            if (!toUpdate.isEmpty()) {
                try {
                    // Solo columnas de puntos: un saveAll de la entidad entera pisaría una predicción guardada a la vez.
                    java.time.Instant now = java.time.Instant.now();
                    toUpdate.forEach((id, score) -> predictionRepository.saveCalculatedScore(id, score.getTotal(),
                            score.getR1(), score.getR32(), score.getR16(), score.getQf(), score.getSf(),
                            score.getFinals(), score.getScorer(), score.getMatchPoints(), score.getStandings(), now));
                    survivorIds.forEach(id -> predictionRepository.saveSurvivorEliminated(id,
                            toUpdate.get(id).isEliminated()));
                } catch (Exception e) {
                    log.warn("Could not save materialized prediction scores: {}", e.getMessage());
                }
            }
        }

        addLeagueMembersWithoutPredictions(groupId, leaderboard, membershipPayment);
        leaderboard.sort(LEADERBOARD_ORDER);
        return leaderboard;
    }

    /** Cuándo cayó cada porra superviviente eliminada (su partido o la jornada que no eligió). */
    private Map<Long, java.time.Instant> survivorEliminations(Edition edition, List<MatchPrediction> picks) {
        Map<Long, java.time.Instant> eliminatedAt = new HashMap<>();
        SurvivorContext survivors = new SurvivorContext();
        picks.stream()
                .filter(pick -> pick != null && pick.getPrediction() != null && pick.getPrediction().getId() != null)
                .collect(Collectors.groupingBy(MatchPrediction::getPrediction))
                .forEach((prediction, own) -> {
                    Long id = prediction.getId();
                    SurvivorRules.Standing standing = survivors.standing(edition,
                            prediction.getUser() != null ? prediction.getUser().getId() : null,
                            prediction.getCreatedAt(), own);
                    if (standing.eliminated() && standing.eliminatedAt() != null) eliminatedAt.put(id, standing.eliminatedAt());
                });
        return eliminatedAt;
    }

    /** Elección hecha de antemano para un partido posterior al que eliminó a su porra: ya no suma. */
    private static boolean afterElimination(MatchPrediction pick, java.time.Instant eliminatedAt) {
        return eliminatedAt != null && pick.getMatch() != null && pick.getMatch().getMatchDate() != null
                && pick.getMatch().getMatchDate().isAfter(eliminatedAt);
    }

    /** Una sola consulta para los pronósticos por partido de todas las porras de la clasificación. */
    /** Fila de la clasificación con los puntos ya guardados de la porra. */
    private ParticipantScoreDTO materializedScore(Prediction pred, Map<Long, String> membershipPayment) {
        return ParticipantScoreDTO.builder()
                .id(pred.getId())
                .userId(pred.getUser() != null ? pred.getUser().getId() : null)
                .name(app.porrapp.util.TextSanitizer.fixParticipantName(pred.getParticipantName()))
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

    private Map<Long, List<MatchPrediction>> matchPredictionsByPrediction(List<Prediction> predictions) {
        List<Long> ids = predictions.stream().map(Prediction::getId).filter(Objects::nonNull).toList();
        if (ids.isEmpty()) return Map.of();
        return matchPredictionRepository.findWithMatchByPredictionIdIn(ids).stream()
                .collect(Collectors.groupingBy(mp -> mp.getPrediction().getId()));
    }

    /**
     * Estado de pago por usuario, o null si la liga no cobra cuota (nadie queda pendiente). Ver
     * {@link app.porrapp.service.league.PaymentRule}.
     */
    private Map<Long, String> getMembershipPaymentStatus(Long groupId, List<Prediction> predictions) {
        if (groupId == null) return null;
        List<Membership> memberships = membershipRepository.findByLeagueId(groupId);
        // La liga sale de sus miembros o, si no tiene, de sus predicciones.
        app.porrapp.model.League league = memberships.stream().map(Membership::getLeague).filter(Objects::nonNull)
                .findFirst()
                .orElseGet(() -> predictions.stream().map(Prediction::getEdition).filter(Objects::nonNull)
                        .map(Edition::getLeague).filter(Objects::nonNull).findFirst().orElse(null));
        if (!app.porrapp.service.league.PaymentRule.charges(league)) return null;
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
        if (status != null) return !app.porrapp.service.league.PaymentRule.PAID.equalsIgnoreCase(status);
        return !Boolean.TRUE.equals(pred.getPaid());
    }

    private void addLeagueMembersWithoutPredictions(Long groupId, List<ParticipantScoreDTO> leaderboard,
            Map<Long, String> membershipPayment) {
        if (groupId == null) return;
        // Superviviente: quien no ha elegido nunca también cae en cuanto se le pasa una jornada.
        Edition survivorEdition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE")
                .filter(edition -> edition.getPoolFormat() == app.porrapp.model.PoolFormat.SURVIVOR)
                .orElse(null);
        SurvivorContext survivors = new SurvivorContext();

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
                    .name(app.porrapp.util.TextSanitizer.fixParticipantName(user.getParticipantName()))
                    .avatarUrl(user.getAvatarUrl())
                    .predictionName("")
                    // Mismo criterio que en Administrar: con cuota, quien no ha pagado sale pendiente.
                    .pending(membershipPayment != null && !app.porrapp.service.league.PaymentRule.PAID
                            .equalsIgnoreCase(membership.getPaymentStatus()))
                    .r1(0).r32(0).r16(0).qf(0).sf(0).finals(0).scorer(0).matchPoints(0).standings(0).total(0)
                    .eliminated(survivorEdition != null
                            && survivors.standing(survivorEdition, user.getId(), null, List.of()).eliminated())
                    .log(new ArrayList<>())
                    .exactMatches(new HashMap<>())
                    .passedTeams(new HashMap<>())
                    .build());
        }

        leaderboard.sort((a, b) -> {
            if (a.getTotal() != b.getTotal()) return Integer.compare(b.getTotal(), a.getTotal());
            if (a.getMatchPoints() != b.getMatchPoints()) return Integer.compare(b.getMatchPoints(), a.getMatchPoints());
            String nameA = a.getName() != null ? a.getName() : "";
            String nameB = b.getName() != null ? b.getName() : "";
            return nameA.compareToIgnoreCase(nameB);
        });
    }

    /**
     * Devuelve el desglose de puntos por jornada de todos los participantes de una liga.
     * Solo incluye puntos positivos; el frontend muestra 0 cuando no hay aciertos.
     *
     * @param groupId ID de la liga. Si es null se calcula sobre todas las porras.
     * @return Jornadas ordenadas cronológicamente con sus puntos por pronóstico.
     */
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public List<MatchdayPointsDTO> getMatchdayBreakdown(Long groupId) {
        // Sin liga o sin edición activa no hay jornadas que desglosar: nunca se cargan las tablas enteras.
        Edition edition = groupId != null
                ? editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null)
                : null;
        if (edition == null || edition.getCompetition() == null) {
            return List.of();
        }

        List<Prediction> groupPredictions = predictionRepository.findByEditionLeagueIdWithUserAndEdition(groupId);

        Set<Long> participantPredictionIds = groupPredictions.stream()
                .map(Prediction::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        // Las jornadas de una liga que elige sus partidos son solo las que tienen alguno de los suyos; en
        // una que junta varias competiciones, sus semanas.
        List<Match> competitionMatches = MatchSelectionService.leagueCalendar(matchSelectionService, edition, matchRepository::findByCompetitionId);

        Map<String, MatchdayAccumulator> matchdays = new LinkedHashMap<>();
        competitionMatches.stream()
                .filter(Objects::nonNull)
                .filter(m -> m.getMatchDate() != null)
                .sorted(Comparator.comparing(Match::getMatchDate))
                .forEach(match -> {
                    String label = MatchRound.label(edition, match);
                    if (isUsableMatchdayLabel(label)) {
                        matchdays.computeIfAbsent(label, key -> new MatchdayAccumulator(label, match.getMatchDate()))
                                .addMatch(match);
                    }
                });

        List<MatchPrediction> matchPredictions = matchPredictionRepository.findByPredictionEditionLeagueId(groupId);
        Map<Long, java.time.Instant> eliminatedAt = edition.getPoolFormat() == app.porrapp.model.PoolFormat.SURVIVOR
                ? survivorEliminations(edition, matchPredictions) : Map.of();

        for (MatchPrediction matchPrediction : matchPredictions) {
            if (matchPrediction != null && matchPrediction.getPrediction() != null
                    && afterElimination(matchPrediction, eliminatedAt.get(matchPrediction.getPrediction().getId()))) {
                continue;
            }
            if (matchPrediction == null
                    || matchPrediction.getPointsAwarded() == null
                    || matchPrediction.getPointsAwarded() <= 0
                    || matchPrediction.getPrediction() == null
                    || matchPrediction.getPrediction().getId() == null
                    || matchPrediction.getMatch() == null
                    || !participantPredictionIds.contains(matchPrediction.getPrediction().getId())) {
                continue;
            }

            String label = MatchRound.label(edition, matchPrediction.getMatch());
            if (!isUsableMatchdayLabel(label)) continue;

            matchdays.computeIfAbsent(label,
                            key -> new MatchdayAccumulator(label, matchPrediction.getMatch().getMatchDate()))
                    .addPoints(matchPrediction.getPrediction().getId(), matchPrediction.getPointsAwarded());
        }

        List<MatchdayAccumulator> ordered = new ArrayList<>(matchdays.values());
        MatchRound.sortNumberedMatchdays(ordered, accumulator -> accumulator.label);

        // La actual es la primera con algo por jugar en su fecha: un aplazado con fecha nueva no retiene
        // su jornada. Si solo quedan aplazados, la de uno de ellos.
        int currentIndex = -1;
        int index = 0;
        for (MatchdayAccumulator accumulator : ordered) {
            if (LateMatches.hasOnTimeMatchToPlay(accumulator.matches)) {
                currentIndex = index;
                break;
            }
            index++;
        }
        if (currentIndex < 0) {
            index = 0;
            for (MatchdayAccumulator accumulator : ordered) {
                if (!accumulator.finished) {
                    currentIndex = index;
                    break;
                }
                index++;
            }
        }
        if (currentIndex < 0 && !matchdays.isEmpty()) {
            currentIndex = matchdays.size() - 1;
        }

        List<MatchdayPointsDTO> result = new ArrayList<>(matchdays.size());
        index = 0;
        for (MatchdayAccumulator accumulator : ordered) {
            result.add(MatchdayPointsDTO.builder()
                    .label(accumulator.label)
                    .date(accumulator.date)
                    .finished(accumulator.finished)
                    .current(index == currentIndex)
                    .matchCount(accumulator.matchCount)
                    .pointsByPrediction(accumulator.points)
                    .build());
            index++;
        }
        return result;
    }

    private boolean isUsableMatchdayLabel(String label) {
        return label != null && !label.isBlank() && !"Sin jornada".equalsIgnoreCase(label);
    }

    private static final class MatchdayAccumulator {
        private final String label;
        private final Map<Long, Integer> points = new HashMap<>();
        private final List<Match> matches = new ArrayList<>();
        private Instant date;
        private int matchCount;
        private boolean finished = true;

        private MatchdayAccumulator(String label, Instant date) {
            this.label = label;
            this.date = date;
        }

        private void addMatch(Match match) {
            matchCount++;
            matches.add(match);
            if (match.getMatchDate() != null && (date == null || match.getMatchDate().isBefore(date))) {
                date = match.getMatchDate();
            }
            if (LateMatches.isStillToPlay(match)) {
                finished = false;
            }
        }

        private void addPoints(Long predictionId, int pointsAwarded) {
            points.merge(predictionId, pointsAwarded, Integer::sum);
        }
    }

    /**
     * Registro de puntos de cada porra de la liga (id de la porra -> entradas), calculado entero: la
     * clasificación guardada solo tiene los totales, no el detalle. La clave incluye los totales de la
     * clasificación ({@code fingerprint}), así que en cuanto cambia un punto se vuelve a calcular.
     */
    @Cacheable(value = "leaderboardLogs", key = "#groupId + ':' + #fingerprint", sync = true)
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public Map<Long, List<ParticipantScoreDTO.LogEntry>> getLeaderboardLogs(Long groupId, String fingerprint) {
        if (groupId == null) return Map.of();
        List<Prediction> predictions = predictionRepository.findByEditionLeagueIdWithUserAndEdition(groupId);
        Map<Long, List<MatchPrediction>> matchPredsByPrediction = matchPredictionsByPrediction(predictions);
        TournamentResults tournaments = new TournamentResults();
        SurvivorContext survivors = new SurvivorContext();
        Map<String, ScoringStrategy> strategiesByRules = new HashMap<>();
        Map<Long, List<ParticipantScoreDTO.LogEntry>> logs = new java.util.LinkedHashMap<>();
        for (Prediction pred : predictions) {
            if (pred.getId() == null) continue;
            ScoringRuleSet rules = ScoringRuleSet.effectiveForEdition(pred.getEdition());
            ScoringStrategy strategy = strategiesByRules.computeIfAbsent(rules.toJson(),
                    json -> scoringStrategy.withRules(rules));
            ParticipantScoreDTO score = scorePrediction(pred,
                    matchPredsByPrediction.getOrDefault(pred.getId(), List.of()), tournaments, strategy, survivors);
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

    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public ParticipantScoreDTO calculateScoreForPrediction(Long predictionId) {
        if (predictionId == null) return null;
        Prediction pred = predictionRepository.findById(predictionId).orElse(null);
        if (pred == null) return null;

        ParticipantScoreDTO score = scorePrediction(pred, matchPredictionRepository.findWithMatchByPredictionIdIn(List.of(pred.getId())),
                new TournamentResults(),
                scoringStrategy.withRules(ScoringRuleSet.effectiveForEdition(pred.getEdition())), new SurvivorContext());
        app.porrapp.model.League league = pred.getEdition() != null ? pred.getEdition().getLeague() : null;
        String membershipStatus = league == null || pred.getUser() == null ? null
                : membershipRepository.findById(new Membership.MembershipId(pred.getUser().getId(), league.getId()))
                        .map(m -> m.getPaymentStatus() != null ? m.getPaymentStatus() : "PENDING").orElse(null);
        score.setPending(app.porrapp.service.league.PaymentRule.pending(league, membershipStatus, pred.getPaid()));
        return score;
    }

    /**
     * Solo los cuadros del torneo con fase de grupos se puntúan contra su clasificación y su cuadro
     * oficiales; las ligas por jornadas, los cuadros propios y el resto de deportes no los necesitan.
     */
    private static boolean scoresAgainstOfficialBracket(Prediction pred) {
        Edition edition = pred.getEdition();
        return pred.getBracketData() != null && edition != null && edition.isGroupTournamentBracket()
                && !PredictableBracket.applies(edition);
    }

    /**
     * Resultados y goleadores oficiales de los torneos con grupos, leídos una vez por torneo en cada
     * cálculo y solo cuando alguna porra se puntúa contra ellos.
     */
    private final class TournamentResults {
        private final Map<Long, OfficialResultsService.OfficialResults> official = new HashMap<>();
        private final Map<Long, List<TopScorerDTO>> scorers = new HashMap<>();

        OfficialResultsService.OfficialResults officialFor(Prediction pred) {
            Competition tournament = pred.getEdition().getCompetition();
            return official.computeIfAbsent(tournament.getId(), id -> officialResultsService.current(tournament));
        }

        List<TopScorerDTO> scorersFor(Prediction pred) {
            if (!pred.getEdition().scoresPichichi()) return Collections.emptyList();
            Competition tournament = pred.getEdition().getCompetition();
            return scorers.computeIfAbsent(tournament.getId(), id -> topScorerService.getTopScorers(tournament));
        }

        private final Map<Long, List<app.porrapp.model.SeasonStanding>> frozenTables = new HashMap<>();

        /** Puntos de las zonas de una porra de temporada completa, con la tabla congelada leída una vez. */
        SeasonStandingsService.Score seasonStandingsFor(Prediction pred, PredictionDataDTO data) {
            Edition edition = pred.getEdition();
            Competition competition = edition.getCompetition();
            List<app.porrapp.model.SeasonStanding> frozen = frozenTables.computeIfAbsent(competition.getId(),
                    seasonStandingsService::frozen);
            return SeasonStandingsService.score(data.getStandings(), frozen,
                    app.porrapp.model.SeasonFormat.of(competition), ScoringRuleSet.effectiveForEdition(edition));
        }

        private final Map<Long, Map<Long, ScorerPick>> scorerPicks = new HashMap<>();
        private final Map<Long, Boolean> finished = new HashMap<>();
        private final Map<Long, Integer> scorerPoints = new HashMap<>();

        /** Pichichi de la porra: el de su cuadro o el elegido aparte, con el jugador que le asignara el administrador. */
        ScorerChoice scorerChoiceFor(Prediction pred) {
            Edition edition = pred.getEdition();
            if (edition == null || !edition.scoresPichichi()) return null;
            Map<Long, ScorerPick> rows = scorerPicks.computeIfAbsent(edition.getId(),
                    id -> scorerPickRepository.findByEditionId(id).stream()
                            .collect(Collectors.toMap(ScorerPick::getPredictionId, row -> row)));
            return ScorerChoice.of(edition, pred, rows.get(pred.getId()));
        }

        /** Si la porra tiene pichichi elegido aparte del cuadro (liga por jornadas). */
        boolean hasStandaloneScorer(Prediction pred) {
            Edition edition = pred.getEdition();
            if (edition == null || !edition.scoresPichichi() || edition.pichichiInBracket()) return false;
            ScorerChoice choice = scorerChoiceFor(pred);
            return choice != null && !choice.isBlank();
        }

        /**
         * Puntos del pichichi de una liga que lo elige aparte (por jornadas): se dan cuando la liga ha
         * terminado, con los goleadores de su competición. Null si no acierta, no ha elegido o aún no toca.
         */
        TopScorerAward.Award standaloneScorerAward(Prediction pred) {
            if (!hasStandaloneScorer(pred)) return null;
            Edition edition = pred.getEdition();
            ScorerChoice choice = scorerChoiceFor(pred);
            int points = scorerPoints.computeIfAbsent(edition.getId(),
                    id -> ScoringRuleSet.effectiveForEdition(edition).getTopScorerPoints());
            if (points <= 0) return null;
            if (!finished.computeIfAbsent(edition.getId(), id -> leagueClosure.isFinished(edition, Instant.now()))) return null;
            return TopScorerAward.evaluate(choice, scorersFor(pred), null, points);
        }
    }

    /** Puntos del cuadro (si lo tiene, con las reglas de su edición) más los de los pronósticos por partido. */
    private ParticipantScoreDTO scorePrediction(Prediction pred, List<MatchPrediction> matchPreds,
                                                TournamentResults tournaments,
                                                ScoringStrategy strategy, SurvivorContext survivors) {
        PredictionDataDTO participant = pred.getBracketData();
        ParticipantScoreDTO score;
        Edition edition = pred.getEdition();
        if (participant != null && PredictableBracket.applies(edition)) {
            score = customBracketScoringService.score(pred);
        } else if (scoresAgainstOfficialBracket(pred)) {
            OfficialResultsService.OfficialResults official = tournaments.officialFor(pred);
            score = calculatePoints(strategy, new CalculationContext(participant, official.bracket(), official.groupPoints(),
                    official.orderedTeamsPerGroup(), official.bestThirds(), tournaments.scorersFor(pred), official.roundOf16(),
                    official.quarterFinals(), official.semiFinals(), official.finalists(), official.champion(),
                    tournaments.scorerChoiceFor(pred)));
            // El cuadro de los demás no se ve antes del cierre (igual que en PredictionService).
            if (edition != null && edition.isLocked()) {
                score.setThirdPlaceMatch(participant.getThirdPlaceMatch());
                score.setThirdPlaceWinner(participant.getThirdPlaceWinner());
            }
        } else {
            score = emptyScore();
        }

        TopScorerAward.Award scorerAward = tournaments.standaloneScorerAward(pred);
        if (scorerAward != null) {
            score.setScorer(score.getScorer() + scorerAward.points());
            score.setTotal(score.getTotal() + scorerAward.points());
            score.getLog().add(ParticipantScoreDTO.LogEntry.builder()
                    .stage("scorer").amount(scorerAward.points()).msg(scorerAward.message()).build());
        }

        // Temporada completa: las zonas de la fase regular, con la tabla congelada al terminarla.
        if (participant != null && edition != null && edition.playsPhase(app.porrapp.model.SeasonPhase.STANDINGS)) {
            SeasonStandingsService.Score standings = tournaments.seasonStandingsFor(pred, participant);
            score.setStandings(standings.points());
            score.setTotal(score.getTotal() + standings.points());
            standings.log().forEach(score.getLog()::add);
        }

        int matchPoints = 0;
        if (edition != null && edition.getPoolFormat() == app.porrapp.model.PoolFormat.SURVIVOR) {
            SurvivorRules.Standing standing = survivors.standing(edition,
                    pred.getUser() != null ? pred.getUser().getId() : null, pred.getCreatedAt(), matchPreds);
            matchPoints = standing.survived() * SurvivorRules.Settings.of(edition).roundPoints();
            score.setEliminated(standing.eliminated());
            if (matchPoints > 0) {
                score.getLog().add(ParticipantScoreDTO.LogEntry.builder()
                        .stage("matchday")
                        .amount(matchPoints)
                        .msg("Jornadas superadas: " + standing.survived())
                        .build());
            }
            matchPreds = List.of();
        }
        for (MatchPrediction mp : matchPreds) {
            if (mp.getPointsAwarded() != null && mp.getPointsAwarded() > 0) {
                matchPoints += mp.getPointsAwarded();
                score.getLog().add(ParticipantScoreDTO.LogEntry.builder()
                        .stage("matchday")
                        .amount(mp.getPointsAwarded())
                        .msg(mp.getScoringDetails() != null ? mp.getScoringDetails() : ("Acierto en partido (+ " + mp.getPointsAwarded() + " pts)"))
                        .build());
            }
        }
        score.setMatchPoints(matchPoints);
        score.setTotal(score.getTotal() + matchPoints);
        score.setId(pred.getId());
        score.setUserId(pred.getUser() != null ? pred.getUser().getId() : null);
        score.setName(app.porrapp.util.TextSanitizer.fixParticipantName(pred.getParticipantName()));
        score.setPredictionName(pred.getPredictionName());
        score.setAvatarUrl(pred.getUser() != null ? pred.getUser().getAvatarUrl() : null);
        return score;
    }

    /**
     * Situación de cada porra superviviente con todo el calendario de su competición, para contar
     * también las jornadas sin elegir. Carga cada calendario y cada fecha de entrada una sola vez.
     */
    private final class SurvivorContext {
        private final Map<Long, List<Match>> calendars = new HashMap<>();
        private final java.time.Instant now = java.time.Instant.now();

        SurvivorRules.Standing standing(Edition edition, Long userId, java.time.Instant fallbackStart,
                                        List<MatchPrediction> picks) {
            Long competitionId = edition.getCompetition() != null ? edition.getCompetition().getId() : null;
            List<Match> calendar = competitionId == null ? List.of()
                    : calendars.computeIfAbsent(competitionId, matchRepository::findByCompetitionId);
            java.time.Instant startAt = fallbackStart;
            if (userId != null && edition.getLeague() != null && edition.getLeague().getId() != null) {
                startAt = membershipRepository.findById(new Membership.MembershipId(userId, edition.getLeague().getId()))
                        .map(Membership::getJoinedAt)
                        .orElse(fallbackStart);
            }
            return SurvivorRules.standing(picks, calendar, startAt, now, SurvivorRules.Settings.of(edition));
        }
    }

    private static ParticipantScoreDTO emptyScore() {
        return ParticipantScoreDTO.builder()
                .r1(0).r32(0).r16(0).qf(0).sf(0).finals(0).scorer(0).matchPoints(0).standings(0).total(0)
                .log(new ArrayList<>())
                .exactMatches(new HashMap<>())
                .passedTeams(new HashMap<>())
                .build();
    }

    private static ParticipantScoreDTO calculatePoints(ScoringStrategy strategy, CalculationContext ctx) {
        ParticipantScoreDTO score = emptyScore();
        strategy.evaluateScores(score, ctx);

        int total = score.getR1() + score.getR32() + score.getR16() + score.getQf() + score.getSf() + score.getFinals() + score.getScorer();
        score.setTotal(total);

        return score;
    }
}
