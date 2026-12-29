package app.porrapp.service.prediction;

import app.porrapp.dto.FightInfoDTO;
import app.porrapp.model.Fight;
import app.porrapp.model.Sport;
import app.porrapp.repository.FightRepository;
import app.porrapp.exception.BusinessException;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchdayFixturePredictionDTO;
import app.porrapp.dto.SurvivorStatusDTO;
import app.porrapp.model.*;
import app.porrapp.repository.*;
import app.porrapp.scoring.MatchScoreResult;
import app.porrapp.scoring.MatchScoringCalculator;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.scoring.LolSeriesScoring;
import app.porrapp.scoring.TennisScoring;
import app.porrapp.util.AppTime;
import app.porrapp.util.MatchRound;
import app.porrapp.sports.NflSchedule;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

/** Pronósticos por partido (1X2 y marcador), con cierre al empezar cada partido. */
@Service
@RequiredArgsConstructor
public class MatchPredictionService {

    private final MatchRepository matchRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final PredictionRepository predictionRepository;
    private final UserAccountRepository userAccountRepository;
    private final EditionRepository editionRepository;
    private final MembershipRepository membershipRepository;
    private final MatchScoringCalculator matchScoringCalculator;
    private final ScoreInvalidationService scoreInvalidationService;
    private final MatchSelectionService matchSelectionService;
    private final FightRepository fightRepository;
    private final ReopeningGuard reopeningGuard;
    private final SurvivorLeftPickRepository leftPickRepository;

    private static final String FROZEN = "Moviste la fecha o quitaste el resultado con las predicciones ya cerradas: la tuya se queda como estaba";

    /** Valor de {@code round} que pide solo la jornada en curso: lo que enseña la portada de la liga. */
    public static final String CURRENT_ROUND = "current";

    /**
     * Devuelve los partidos del calendario junto con los pronósticos del usuario y su estado de bloqueo.
     *
     * @param requestedRound jornada que se pide; vacío para la temporada entera y {@link #CURRENT_ROUND}
     *                       para la que está en curso
     */
    @Transactional(readOnly = true)
    public List<MatchdayFixturePredictionDTO> getMatchdayFixtures(String email, Long groupId, String requestedRound) {
        boolean currentOnly = requestedRound != null && CURRENT_ROUND.equalsIgnoreCase(requestedRound.trim());
        String round = currentOnly ? null : requestedRound;
        Edition edition = groupId != null
                ? editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null)
                : null;
        if (groupId != null) requireVisible(edition, groupId, email);

        if (edition == null || !takesMatchPredictions(edition)) {
            return List.of();
        }

        if (edition.getCompetition() == null) {
            throw BusinessException.conflict("La liga no tiene una competición configurada.");
        }
        List<Match> matches = fixturesOf(edition, round);
        CurrentRound current = null;
        if (currentOnly) {
            current = CurrentRound.of(edition, matches);
            matches = current.matches();
        }

        Map<Long, MatchPrediction> predictions = new HashMap<>(ownPredictions(email, groupId, matches));
        // Superviviente: lo elegido antes de salir de la liga y volver se sigue viendo, pero no suma.
        Set<Long> leftMatches = new HashSet<>();
        if (edition.getPoolFormat() == PoolFormat.SURVIVOR && email != null) {
            Long userId = userAccountRepository.findByGoogleEmail(email).map(UserAccount::getId).orElse(null);
            for (MatchPrediction pick : SurvivorRules.leftPicks(edition, predictions.values(),
                    leftPicks(edition, userId), matches)) {
                predictions.put(pick.getMatch().getId(), pick);
                leftMatches.add(pick.getMatch().getId());
            }
        }
        ScoringRuleSet rules = ScoringRuleSet.forEdition(edition);
        Map<Long, Fight> fights = MatchPointsService.fightsOf(fightRepository, matches);

        Set<Long> frozen = email == null || edition.getCompetition().getOwnerLeague() == null ? Set.of()
                : reopeningGuard.frozenFor(userAccountRepository.findByGoogleEmail(email).map(UserAccount::getId)
                        .orElse(null), edition);
        Instant now = Instant.now();
        Map<Long, Instant> lockTimes = MatchdayLock.lockTimes(edition, matches,
                MatchdayLock.needsWholeCalendar(edition) ? leagueCalendar(edition) : matches);
        Instant eliminatedAt = eliminatedAt(edition, email, groupId, predictions.values());
        List<MatchdayFixturePredictionDTO> result = new ArrayList<>();
        for (Match match : matches) {
            MatchPrediction prediction = predictions.get(match.getId());
            Fight fight = fights.get(match.getId());
            boolean otherRound = current != null && current.isFromOtherRound(edition, match);
            MatchScoreResult points = currentPoints(prediction, match, fight, rules);
            if (points != null && eliminatedAt != null && match.getMatchDate() != null
                    && match.getMatchDate().isAfter(eliminatedAt)) {
                points = MatchScoreResult.zero("Ya estabas eliminado");
            }
            if (points != null && leftMatches.contains(match.getId())) {
                points = new MatchScoreResult(0, false, points.correctSign(), false, points.explanation());
            }
            result.add(toFixture(edition, match, fight, prediction, points,
                    picksScore(edition, match, rules), otherRound, lockTimes.get(match.getId()), frozen.contains(match.getId()), now));
        }
        return result;
    }

    /**
     * Misma regla que al guardar: en una liga pública cualquiera puede pronosticar, así que también ve sus
     * partidos; en una privada, solo los miembros.
     */
    private void requireVisible(Edition edition, Long groupId, String email) {
        if (edition != null && edition.getLeague() != null && edition.getLeague().isPublicLeague()) return;
        boolean member = email != null && !email.isBlank() && userAccountRepository.findByGoogleEmail(email)
                .filter(user -> membershipRepository.existsById(new Membership.MembershipId(user.getId(), groupId)))
                .isPresent();
        if (!member) throw BusinessException.forbidden("No perteneces a esta liga privada.");
    }

    /** La liga predice partidos sueltos; una temporada completa, solo si juega la fase de jornadas. */
    static boolean takesMatchPredictions(Edition edition) {
        return PoolFormat.takesMatchPredictions(edition.getPoolFormat())
                && (edition.getPoolFormat() != PoolFormat.SEASON || edition.playsPhase(SeasonPhase.MATCHDAYS));
    }

    /** Partidos de la liga en una jornada, o los de toda la temporada si no se pide ninguna. */
    private List<Match> fixturesOf(Edition edition, String requestedRound) {
        String round = requestedRound == null ? "" : requestedRound.trim();
        Long competitionId = edition.getCompetition().getId();
        List<Match> matches;
        if (edition.isMultiCompetition()) {
            // Varias competiciones: la jornada es la semana de la liga, que no se guarda en los partidos.
            matches = leagueCalendar(edition).stream()
                    .filter(m -> round.isEmpty() || round.equalsIgnoreCase(MatchRound.label(edition, m)))
                    .sorted(Match.BY_DATE)
                    .toList();
        } else if (!round.isEmpty()) {
            // La jornada se filtra en SQL; el filtro en Java solo afina lo que la consulta deja pasar.
            MatchRound.Lookup lookup = MatchRound.lookup(round);
            matches = matchRepository.findRoundCandidates(competitionId, lookup.names(), lookup.dayStart(),
                            lookup.dayEnd(), lookup.undated()).stream()
                    .filter(m -> MatchRound.matches(m, round))
                    .toList();
        } else {
            matches = matchRepository.findByCompetitionIdOrderByMatchDateAsc(competitionId);
        }
        // Fuera los partidos fantasma, con los dos equipos «Por definir».
        List<Match> real = matches.stream()
                .filter(m -> m.getHomeTeam() == null || m.getAwayTeam() == null
                        || !Team.isPlaceholder(m.getHomeTeam()) || !Team.isPlaceholder(m.getAwayTeam()))
                .toList();
        // Una liga que elige sus partidos solo ve los suyos.
        return MatchSelectionService.selects(edition) ? matchSelectionService.filter(edition, real) : real;
    }

    private List<Match> leagueCalendar(Edition edition) {
        return MatchSelectionService.leagueCalendar(matchSelectionService, edition, matchRepository::findByCompetitionId);
    }

    /** Los pronósticos del usuario en esos partidos (no los de toda la temporada), por id de partido. */
    private Map<Long, MatchPrediction> ownPredictions(String email, Long groupId, List<Match> matches) {
        if (email == null || email.isBlank()) return Map.of();
        Prediction prediction = predictionRepository.findByUserGoogleEmailAndEditionLeagueId(email, groupId).orElse(null);
        if (prediction == null || matches.isEmpty()) return Map.of();
        Map<Long, MatchPrediction> byMatch = new HashMap<>();
        for (MatchPrediction pick : matchPredictionRepository.findByPredictionIdAndMatchIdIn(prediction.getId(),
                matches.stream().map(Match::getId).toList())) {
            if (pick.getMatch() != null) byMatch.put(pick.getMatch().getId(), pick);
        }
        return byMatch;
    }

    /** Puntos al marcador de ahora mismo, aunque aún no se hayan guardado; si no se puede puntuar, los guardados. */
    private MatchScoreResult currentPoints(MatchPrediction prediction, Match match, Fight fight, ScoringRuleSet rules) {
        if (prediction == null) return null;
        // El tenis se puntúa en cuanto hay ganador, también en una retirada o un W.O.
        boolean scorable = PickScoring.hasResult(match)
                && (TennisScoring.applies(match) || PickScoring.isUnderway(match));
        return scorable ? PickScoring.score(matchScoringCalculator, prediction, match, fight, rules) : null;
    }

    /** Si en el partido se puede predecir el marcador, además del signo. */
    static boolean picksScore(Edition edition, Match match, ScoringRuleSet rules) {
        return rules.getScorePrediction() == 1 && edition.getPoolFormat() != PoolFormat.SURVIVOR
                && Sport.allowsDraws(match);
    }

    private static MatchdayFixturePredictionDTO toFixture(Edition edition, Match match, Fight fight,
                                                          MatchPrediction prediction, MatchScoreResult points,
                                                          boolean scorePick, boolean otherRound, Instant lockAt, boolean frozen, Instant now) {
        Team home = match.getHomeTeam();
        Team away = match.getAwayTeam();
        Competition competition = match.getCompetition();
        boolean multiCompetition = edition.isMultiCompetition();
        boolean tennis = TennisScoring.applies(match);
        boolean lol = LolSeriesScoring.applies(match);
        String lockReason = lockReason(edition, match, fight, lockAt, now);
        boolean ownMove = lockReason == null && frozen;
        // Con cierre por días o jornadas, el partido que cambió puede ser otro del mismo día.
        if (ownMove) lockReason = MatchdayLock.needsWholeCalendar(edition)
                ? "Cerrado para ti: cambiaste un partido de este día" : "Cerrado para ti: cambiaste este partido";
        var fixture = MatchdayFixturePredictionDTO.builder()
                .matchId(match.getId())
                // En el LoL, el resultado de la serie (2-1, 3-0) se elige como los sets del tenis; en
                // superviviente solo se elige un equipo.
                .setsToWin(tennis ? Integer.valueOf(TennisScoring.setsToWin(competition))
                        : lol && edition.getPoolFormat() != PoolFormat.SURVIVOR ? LolSeriesScoring.gamesToWin(match) : null)
                .bestOf(lol ? match.getBestOf() : null)
                .winnerSign(tennis || lol ? TennisScoring.winnerSign(match) : null)
                .homeTeam(home != null ? home.getName() : Team.PLACEHOLDER_NAME)
                .awayTeam(away != null ? away.getName() : Team.PLACEHOLDER_NAME)
                .homeTeamId(home != null ? home.getId() : null)
                .awayTeamId(away != null ? away.getId() : null)
                .homeTeamLogo(home != null ? home.getLogoUrl() : null)
                .awayTeamLogo(away != null ? away.getLogoUrl() : null)
                .matchDate(match.getMatchDate())
                .round(MatchRound.label(edition, match))
                .otherRound(otherRound ? Boolean.TRUE : null)
                // En una liga de varias competiciones la jornada es la semana, no el grupo.
                .groupName(multiCompetition ? null : match.getGroupName())
                .competitionName(multiCompetition && competition != null ? competition.getName() : null)
                .sport(competition != null ? competition.rulesSport().name() : null)
                .finished(match.getFinished())
                .status(match.getStatus() != null ? match.getStatus().name() : null)
                .actualHomeScore(match.getHomeScore())
                .actualAwayScore(match.getAwayScore())
                .displayClock(match.getDisplayClock())
                .fight(FightInfoDTO.of(fight, match))
                .scorePick(scorePick)
                .locked(lockReason != null)
                .ownMove(ownMove)
                .awaitingTeams(MatchdayLock.awaitingTeams(match))
                .lockAt(lockAt)
                .lockReason(lockReason != null ? lockReason : "Abierto");
        if (prediction != null) {
            fixture.predHomeScore(prediction.getHomeScore())
                    .predAwayScore(prediction.getAwayScore())
                    .predSign(prediction.getPredictionSign())
                    .predMethod(prediction.getPredictedMethod())
                    .predRound(prediction.getPredictedRound())
                    .predChosenAt(prediction.chosenAtMillis())
                    .pointsAwarded(points != null ? Integer.valueOf(points.totalPoints()) : prediction.getPointsAwarded())
                    .isExactScore(points != null ? Boolean.valueOf(points.exactScore()) : prediction.getIsExactScore())
                    .isCorrectSign(points != null ? Boolean.valueOf(points.correctSign()) : prediction.getIsCorrectSign())
                    .scoringDetails(points != null ? points.explanation() : prediction.getScoringDetails());
        }
        return fixture.build();
    }

    /** Por qué no se puede pronosticar el partido; null si está abierto. */
    private static String lockReason(Edition edition, Match match, Fight fight, Instant lockAt, Instant now) {
        MatchdayLock.Closure closure = MatchdayLock.closure(edition, match, lockAt, now);
        if (!closure.isClosed()) {
            return MatchdayLock.awaitingTeams(match) ? MatchdayLock.awaitingTeamsReason(match) : null;
        }
        return switch (closure) {
            case EDITION_LOCKED -> "La porra ha finalizado su plazo de inscripción general";
            case FINISHED -> "El partido ya ha finalizado";
            case STATUS -> fight != null && match.getStatus() == MatchStatusNormalized.CANCELLED
                    ? "Pelea cancelada: no puntúa" : "El estado del partido no admite predicciones";
            default -> MatchdayLock.reason(edition, match, now);
        };
    }

    /** Situación del usuario en una liga superviviente: vivo o eliminado y equipos ya elegidos. */
    @Transactional(readOnly = true)
    public SurvivorStatusDTO getSurvivorStatus(String email, Long groupId) {
        if (groupId == null) throw BusinessException.badRequest("El identificador de grupo es obligatorio");
        Edition edition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null);
        if (edition == null || edition.getPoolFormat() != PoolFormat.SURVIVOR || email == null || email.isBlank()) {
            return SurvivorStatusDTO.empty();
        }
        UserAccount user = userAccountRepository.findByGoogleEmail(email).orElse(null);
        if (user == null) return SurvivorStatusDTO.empty();
        Prediction prediction = predictionRepository.findByUserGoogleEmailAndEditionLeagueId(email, groupId).orElse(null);
        return survivorStatus(edition, user.getId(), prediction, false);
    }

    /**
     * Situación de otro miembro en una liga superviviente. Lo ve quien puede ver la liga, y lo elegido en un
     * partido aún abierto no sale.
     */
    @Transactional(readOnly = true)
    public SurvivorStatusDTO getMemberSurvivorStatus(String email, Long groupId, Long userId) {
        Edition edition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null);
        requireVisible(edition, groupId, email);
        if (edition == null || edition.getPoolFormat() != PoolFormat.SURVIVOR
                || !membershipRepository.existsById(new Membership.MembershipId(userId, groupId))) {
            throw BusinessException.notFound("Participante no encontrado");
        }
        Prediction prediction = predictionRepository.findByUserIdAndEditionLeagueId(userId, groupId).orElse(null);
        return survivorStatus(edition, userId, prediction, true);
    }

    private SurvivorStatusDTO survivorStatus(Edition edition, Long userId, Prediction prediction, boolean closedOnly) {
        List<MatchPrediction> own = prediction != null ? survivorPicks(prediction) : List.of();
        SurvivorRules.Settings settings = SurvivorRules.Settings.of(edition);
        List<SurvivorLeftPick> left = leftPicks(edition, userId);
        SurvivorRules.Standing standing = survivorStanding(edition, userId, prediction, own, left);
        List<MatchPrediction> picks = new ArrayList<>(own);
        picks.addAll(leftPicksWithMatch(edition, own, left));
        List<Match> matches = picks.stream().map(MatchPrediction::getMatch).filter(Objects::nonNull).toList();
        Map<Long, Instant> lockTimes = !closedOnly || matches.isEmpty() ? Map.of() : MatchdayLock.lockTimes(edition, matches,
                MatchdayLock.needsWholeCalendar(edition) ? leagueCalendar(edition) : matches);
        Instant now = Instant.now();
        List<SurvivorStatusDTO.Pick> items = picks.stream()
                .filter(pick -> pick.getMatch() != null)
                .filter(pick -> !closedOnly || MatchdayLock.closure(edition, pick.getMatch(),
                        lockTimes.get(pick.getMatch().getId()), now).isClosed())
                .sorted(Comparator.comparing(pick -> pick.getMatch().getMatchDate(),
                        Comparator.nullsLast(Comparator.naturalOrder())))
                .map(pick -> {
                    Team team = SurvivorRules.pickedTeam(pick);
                    String result = !SurvivorRules.isDecided(pick.getMatch()) ? "PENDING"
                            : SurvivorRules.survives(pick, settings) ? "WON" : "LOST";
                    return new SurvivorStatusDTO.Pick(pick.getMatch().getId(),
                            MatchRound.label(pick.getMatch()),
                            team != null ? team.getId() : null,
                            team != null ? team.getName() : null,
                            team != null ? team.getLogoUrl() : null,
                            result, pick.getMatch().getStatus() == MatchStatusNormalized.CANCELLED);
                })
                .toList();
        return new SurvivorStatusDTO(standing.eliminated(), standing.survived(),
                standing.eliminatedRound(), standing.missed(), items, standing.livesLeft(), settings.lives(),
                settings.drawSurvives());
    }

    /**
     * Guarda o actualiza los pronósticos de una lista de partidos comprobando los plazos individuales.
     */
    @Transactional
    public int saveMatchdayPredictions(String email, Long groupId, List<MatchPredictionItemDTO> items) {
        if (email == null || email.isBlank()) {
            throw BusinessException.forbidden("Usuario no autenticado");
        }
        if (groupId == null) {
            throw BusinessException.badRequest("El identificador de grupo es obligatorio");
        }
        if (items == null || items.isEmpty()) {
            return 0;
        }

        UserAccount user = userAccountRepository.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));

        Edition edition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("No se encontró una edición activa para esta liga"));

        if (!takesMatchPredictions(edition)) {
            throw BusinessException.badRequest("Esta liga no utiliza la modalidad de predicciones por jornadas.");
        }

        if (edition.isLocked()) {
            throw BusinessException.conflict("El plazo general de la porra ha finalizado.");
        }

        Membership.MembershipId memId = new Membership.MembershipId(user.getId(), groupId);
        boolean publicLeague = edition.getLeague() != null && edition.getLeague().isPublicLeague();
        if (!membershipRepository.existsById(memId) && !publicLeague) {
            throw BusinessException.forbidden("No perteneces a esta liga privada. Debes unirte primero con un código de invitación válido.");
        }

        predictionRepository.lockForSaving(user.getId(), edition.getId());
        Prediction prediction = predictionRepository.findByUserGoogleEmailAndEditionLeagueId(email, groupId)
                .orElseGet(() -> createPrediction(user, edition, memId));

        Instant now = Instant.now();
        List<Match> calendar = MatchdayLock.needsWholeCalendar(edition) && edition.getCompetition() != null
                ? leagueCalendar(edition) : null;
        int savedCount = 0;
        boolean survivor = edition.getPoolFormat() == PoolFormat.SURVIVOR;
        List<MatchPrediction> survivorPicks = survivor ? new ArrayList<>(survivorPicks(prediction)) : List.of();
        List<SurvivorLeftPick> survivorLeft = survivor ? leftPicks(edition, user.getId()) : List.of();
        if (survivor && survivorStanding(edition, user.getId(), prediction, survivorPicks, survivorLeft).eliminated()) {
            throw BusinessException.conflict("Ya estás eliminado de esta liga superviviente.");
        }
        if (survivor) survivorPicks.addAll(leftPicksWithMatch(edition, survivorPicks, survivorLeft));
        Set<String> survivorRounds = new HashSet<>();
        MatchSelection selection = MatchSelectionService.selects(edition) ? matchSelectionService.of(edition) : null;
        EventSeries series = MatchSelectionService.series(edition);
        Set<CardSegment> segments = MatchSelectionService.segments(edition);
        Set<Long> leagueCompetitions = Set.copyOf(MatchSelectionService.competitionIds(matchSelectionService, edition));

        // Dos consultas para toda la jornada en vez de dos por partido.
        List<Long> matchIds = items.stream().map(MatchPredictionItemDTO::getMatchId)
                .filter(Objects::nonNull).distinct().toList();
        Map<Long, Match> matchesById = matchRepository.findAllById(matchIds).stream()
                .collect(Collectors.toMap(Match::getId, m -> m));
        Map<Long, MatchPrediction> existingByMatchId = prediction.getId() == null || matchIds.isEmpty()
                ? new HashMap<>()
                : matchPredictionRepository.findByPredictionIdAndMatchIdIn(prediction.getId(), matchIds).stream()
                        .collect(Collectors.toMap(mp -> mp.getMatch().getId(), mp -> mp, (a, b) -> a));
        Map<Long, String> fightSegments = segments == null ? Map.of() : matchSelectionService.fightSegments(matchIds);
        // Las peleas, de una vez; los pronósticos nuevos se escriben todos juntos al final (ids IDENTITY: de uno en
        // uno costaría una sentencia por partido) y los que ya existían los actualiza Hibernate por lotes.
        Map<Long, Fight> fights = MatchPointsService.fightsOf(fightRepository, new ArrayList<>(matchesById.values()));
        Set<MatchPrediction> created = new LinkedHashSet<>();
        Set<Long> frozen = reopeningGuard.frozenFor(user.getId(), edition);
        // Superviviente: jornadas de este envío aún sin repasar; su elección guardada está a punto de cambiar.
        Set<String> waitingRounds = !survivor ? Set.of()
                : matchesById.values().stream().map(MatchRound::label).collect(Collectors.toCollection(HashSet::new));

        for (MatchPredictionItemDTO item : items) {
            if (item.getMatchId() == null) continue;

            Match match = matchesById.get(item.getMatchId());
            if (match == null) throw BusinessException.notFound("Partido no encontrado");

            if (match.getCompetition() == null || !leagueCompetitions.contains(match.getCompetition().getId())) {
                throw BusinessException.badRequest("El partido no pertenece a la competición de esta liga.");
            }
            if (selection != null && !selection.contains(match) || !EventSeries.includes(series, match.getRound())
                    || !CardSegment.includes(segments, fightSegments.get(match.getId()))
                    || !MatchSelectionService.inTennisWindow(edition, match)
                    || !MatchSelectionService.seasonMatchday(edition, match)) {
                throw BusinessException.badRequest("Ese partido no entra en esta liga.");
            }

            requireOpen(edition, match, calendar, now);
            if (frozen.contains(match.getId())) throw BusinessException.conflict(FROZEN + ".");

            boolean mma = Sport.isMma(match.getCompetition());
            String sign = mma ? null : PickRules.sign(match, item, survivor);
            if (survivor && !mma) {
                if (item.getHomeScore() != null || "X".equals(sign)) {
                    throw BusinessException.badRequest("En el modo superviviente se elige un equipo que gane, sin marcador ni empate.");
                }
                if (!survivorRounds.add(MatchRound.label(match))) {
                    throw BusinessException.badRequest("Solo puedes elegir un equipo por " + roundWord(match) + ".");
                }
                waitingRounds.remove(MatchRound.label(match));
                checkSurvivorPick(edition, match, sign, survivorPicks, waitingRounds, calendar, frozen, now);
            }

            MatchPrediction pick = existingByMatchId.computeIfAbsent(match.getId(), id -> MatchPrediction.builder()
                    .prediction(prediction)
                    .match(match)
                    .build());
            if (mma) PickRules.applyFight(pick, item, fights.get(match.getId()));
            else PickRules.applyResult(pick, item, sign);
            pick.chosenAt(AppTime.chosenAt(item.getChosenAt(), now));
            if (pick.getId() == null) created.add(pick);
            // La siguiente elección del mismo envío también cuenta con esta.
            if (survivor && !survivorPicks.contains(pick)) survivorPicks.add(pick);
            savedCount++;
        }
        if (!created.isEmpty()) matchPredictionRepository.insertAll(created);

        return savedCount;
    }

    /** La porra de quien pronostica por primera vez en la liga. */
    private Prediction createPrediction(UserAccount user, Edition edition, Membership.MembershipId membershipId) {
        String paymentStatus = membershipRepository.findById(membershipId)
                .map(Membership::getPaymentStatus)
                .orElse("PENDING");
        // La porra nueva entra en la clasificación. Pronosticar partidos abiertos no cambia
        // ningún punto, así que el resto de guardados no la invalidan.
        scoreInvalidationService.evictLeaderboardAfterCommit(membershipId.getLeagueId());
        return predictionRepository.save(Prediction.builder()
                .user(user)
                .edition(edition)
                .name("Pronósticos de " + user.getParticipantName())
                .paymentStatus(paymentStatus)
                .createdAt(Instant.now())
                .build());
    }

    /** Rechaza el pronóstico de un partido cerrado o que aún no tiene a sus dos equipos. */
    private static void requireOpen(Edition edition, Match match, List<Match> calendar, Instant now) {
        Instant lockAt = MatchdayLock.lockTimes(edition, List.of(match),
                calendar == null ? List.of(match) : calendar).get(match.getId());
        MatchdayLock.Closure closure = MatchdayLock.closure(edition, match, lockAt, now);
        if (closure == MatchdayLock.Closure.STATUS) {
            throw BusinessException.conflict("El estado del partido no admite predicciones.");
        }
        if (closure.isClosed()) {
            String teams = (match.getHomeTeam() != null ? match.getHomeTeam().getName() : "Local") + " vs "
                    + (match.getAwayTeam() != null ? match.getAwayTeam().getName() : "Visitante");
            throw BusinessException.conflict(closure == MatchdayLock.Closure.FINISHED
                    ? "El partido " + teams + " ya ha finalizado y no puede modificarse."
                    : MatchdayLock.reason(edition, match, now) + ": la predicción de " + teams + " está bloqueada.");
        }
        if (MatchdayLock.awaitingTeams(match)) {
            throw BusinessException.conflict(MatchdayLock.awaitingTeamsReason(match)
                    + ": aún no se puede predecir este partido.");
        }
    }

    /**
     * Situación en una liga superviviente con todo el calendario: también cuenta como caída una
     * jornada sin elegir que se cerró después de que el usuario entrase en la liga.
     */
    private SurvivorRules.Standing survivorStanding(Edition edition, Long userId, Prediction prediction,
                                                    List<MatchPrediction> picks, List<SurvivorLeftPick> left) {
        List<Match> calendar = edition.getCompetition() != null
                ? matchRepository.findByCompetitionId(edition.getCompetition().getId()) : List.of();
        Instant startAt = edition.getLeague() == null || userId == null ? null
                : membershipRepository.findById(new Membership.MembershipId(userId, edition.getLeague().getId()))
                        .map(Membership::getJoinedAt)
                        .orElse(prediction != null ? prediction.getCreatedAt() : null);
        return SurvivorRules.standing(picks, calendar, startAt, Instant.now(), SurvivorRules.Settings.of(edition),
                SurvivorRules.locks(edition, calendar), left);
    }

    /** Lo que llevaba quien salió de la liga y ha vuelto. */
    private List<SurvivorLeftPick> leftPicks(Edition edition, Long userId) {
        return edition.getLeague() == null || userId == null ? List.of()
                : leftPickRepository.findByIdLeagueIdAndIdUserId(edition.getLeague().getId(), userId);
    }

    /** Lo elegido antes de salir, con sus partidos: cuenta como jornada elegida y como equipo usado. */
    private List<MatchPrediction> leftPicksWithMatch(Edition edition, List<MatchPrediction> picks,
                                                     List<SurvivorLeftPick> left) {
        List<Long> ids = left.stream().map(SurvivorLeftPick::getMatchId).filter(Objects::nonNull).toList();
        return ids.isEmpty() ? List.of()
                : SurvivorRules.leftPicks(edition, picks, left, matchRepository.findAllById(ids));
    }

    /** Superviviente: cuándo cayó quien pregunta, o null si sigue vivo o no hay ningún resultado suyo que explicar. */
    private Instant eliminatedAt(Edition edition, String email, Long groupId, Collection<MatchPrediction> shown) {
        if (edition.getPoolFormat() != PoolFormat.SURVIVOR
                || shown.stream().noneMatch(pick -> PickScoring.hasResult(pick.getMatch()))) {
            return null;
        }
        return predictionRepository.findByUserGoogleEmailAndEditionLeagueId(email, groupId)
                .map(own -> {
                    Long userId = own.getUser() != null ? own.getUser().getId() : null;
                    return survivorStanding(edition, userId, own, survivorPicks(own), leftPicks(edition, userId))
                            .eliminatedAt();
                })
                .orElse(null);
    }

    /** Elecciones ya guardadas de una porra superviviente, con su partido. */
    private List<MatchPrediction> survivorPicks(Prediction prediction) {
        return prediction.getId() == null ? List.of()
                : matchPredictionRepository.findWithMatchByPredictionIdIn(List.of(prediction.getId()));
    }

    /**
     * Una elección por jornada y sin repetir equipo. Elegir otro partido de la misma jornada sustituye
     * la elección anterior, salvo que su partido ya esté cerrado.
     */
    private void checkSurvivorPick(Edition edition, Match match, String sign, List<MatchPrediction> picks,
                                   Set<String> waitingRounds, List<Match> calendar, Set<Long> frozen, Instant now) {
        Team team = SurvivorRules.pickedTeam(sign, match);
        if (team == null || team.getId() == null || Team.isPlaceholder(team)) {
            throw BusinessException.badRequest("Ese equipo aún no está definido.");
        }
        String round = MatchRound.label(match);
        for (MatchPrediction other : List.copyOf(picks)) {
            Match otherMatch = other.getMatch();
            if (otherMatch == null || Objects.equals(otherMatch.getId(), match.getId())) continue;
            if (round.equals(MatchRound.label(otherMatch))) {
                Instant otherLock = MatchdayLock.lockTimes(edition, List.of(otherMatch),
                        calendar == null ? List.of(otherMatch) : calendar).get(otherMatch.getId());
                if (frozen.contains(otherMatch.getId())
                        || MatchdayLock.closure(edition, otherMatch, otherLock, now).isClosed()) {
                    throw BusinessException.conflict("Tu elección de esta " + roundWord(otherMatch) + " ya está cerrada.");
                }
                // La de antes de salir de la liga no está guardada como predicción.
                if (other.getPrediction().getId() != null) matchPredictionRepository.delete(other);
                picks.remove(other);
                continue;
            }
            // Cambia en este mismo envío: se comprueba al llegar a ella, ya con esta elección.
            if (waitingRounds.contains(MatchRound.label(otherMatch))) continue;
            // En un partido cancelado su equipo no llegó a jugar: se puede volver a elegir.
            if (otherMatch.getStatus() == MatchStatusNormalized.CANCELLED) continue;
            Team used = SurvivorRules.pickedTeam(other);
            if (used != null && Objects.equals(used.getId(), team.getId())) {
                String usedRound = MatchRound.label(otherMatch);
                // NFL: «en la Semana 9» / «en la Ronda divisional»; en el fútbol, «en Jornada 9».
                String at = NflSchedule.isRoundLabel(usedRound) ? "la " + usedRound : usedRound;
                throw BusinessException.conflict(String.format("Ya elegiste a %s en %s.", team.getName(), at));
            }
        }
    }

    /** La NFL se juega por semanas; el resto, por jornadas. */
    private static String roundWord(Match match) {
        return match.getCompetition() != null && NflSchedule.isNfl(match.getCompetition().getExternalId())
                ? "semana" : "jornada";
    }
}
