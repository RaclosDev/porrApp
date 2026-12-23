package app.porrapp.service.league;

import app.porrapp.service.prediction.MatchSelectionService;
import app.porrapp.service.prediction.MatchdayLock;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.SeasonStandingsService;
import app.porrapp.dto.LeagueSummaryDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PokerSessionRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.util.AppTime;
import app.porrapp.util.MatchRound;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.stream.Collectors;

/** Posición, puntos y predicciones pendientes del usuario en cada una de sus ligas. */
@Service
@RequiredArgsConstructor
public class LeagueSummaryService {

    /** Lo que se cierra en la próxima semana cuenta siempre como pendiente. */
    static final Duration PENDING_WINDOW = Duration.ofDays(7);

    /** Hasta dónde se buscan partidos: una jornada en curso cuenta entera aunque se alargue varias semanas. */
    static final Duration LOOKAHEAD = Duration.ofDays(30);

    /** Cuánto atrás se buscan partidos empezados y sin terminar para saber qué jornada está en curso. */
    static final Duration LIVE_WINDOW = Duration.ofDays(1);

    private final LeagueService leagueService;
    private final LeaderboardService leaderboardService;
    private final EditionRepository editionRepository;
    private final MatchRepository matchRepository;
    private final PredictionRepository predictionRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final MatchSelectionService matchSelectionService;
    private final LeagueClosure leagueClosure;
    private final SeasonStandingsService seasonStandingsService;
    private final PokerSessionRepository pokerSessionRepository;

    /**
     * Una liga cuyos partidos son los de su única competición, sin elegir ninguno: lo habitual. Sus consultas
     * se hacen una vez para todas las ligas así; las que eligen partidos o juntan competiciones leen lo suyo.
     */
    private static boolean plain(Edition edition) {
        return edition != null && edition.getCompetition() != null && !edition.isMultiCompetition()
                && edition.getTennisScope() == null && !MatchSelectionService.selects(edition);
    }

    private static boolean pool(League league) {
        // Una liga de marcador no tiene predicciones ni clasificación de porra: su ranking es el del marcador.
        return !(league.isScoreboard() || league.isTournament() || league.isPoker());
    }

    @Transactional(readOnly = true)
    public List<LeagueSummaryDTO> summaries(String email) {
        List<League> leagues = leagueService.getUserLeagues(email);
        if (leagues.isEmpty()) return List.of();
        List<Long> ids = leagues.stream().map(League::getId).toList();
        Map<Long, Edition> editions = editionRepository.findByLeagueIdInAndStatus(ids, "ACTIVE").stream()
                .collect(Collectors.toMap(e -> e.getLeague().getId(), Function.identity(), (a, b) -> a));
        Instant now = Instant.now();
        List<Long> poolIds = leagues.stream().filter(LeagueSummaryService::pool).map(League::getId).toList();
        Map<Long, Prediction> predictions = poolIds.isEmpty() ? Map.of()
                : predictionRepository.findByUserGoogleEmailAndLeagueIdIn(email, poolIds).stream()
                        .collect(Collectors.toMap(p -> p.getEdition().getLeague().getId(), Function.identity(),
                                (a, b) -> a));
        Shared shared = new Shared();
        List<Edition> plain = poolIds.stream().map(editions::get).filter(LeagueSummaryService::plain).toList();
        Set<Long> competitionIds = plain.stream().map(e -> e.getCompetition().getId())
                .collect(Collectors.toCollection(LinkedHashSet::new));
        shared.open = competitionIds.isEmpty() ? Set.of()
                : new HashSet<>(matchRepository.findCompetitionIdsWithOpenMatches(competitionIds));
        Set<Long> pendingCompetitions = plain.stream().filter(LeagueSummaryService::countsPending)
                .map(e -> e.getCompetition().getId()).collect(Collectors.toCollection(LinkedHashSet::new));
        if (!pendingCompetitions.isEmpty()) {
            matchRepository.findUnfinishedStartingBetweenIn(pendingCompetitions, now.minus(LIVE_WINDOW),
                    now.plus(LOOKAHEAD)).forEach(match ->
                    shared.unfinished.computeIfAbsent(match.getCompetition().getId(), id -> new ArrayList<>())
                            .add(match));
            // Las ligas que cierran por jornada o por día necesitan el calendario entero de su competición.
            Set<Long> calendars = plain.stream().filter(LeagueSummaryService::countsPending)
                    .filter(MatchdayLock::needsWholeCalendar).map(e -> e.getCompetition().getId())
                    .filter(shared.unfinished::containsKey).collect(Collectors.toCollection(LinkedHashSet::new));
            if (!calendars.isEmpty()) {
                calendars.forEach(id -> shared.calendars.put(id, new ArrayList<>()));
                matchRepository.findByCompetitionIdIn(calendars).forEach(match ->
                        shared.calendars.get(match.getCompetition().getId()).add(match));
            }
        }

        // Primero lo que cada liga deja abierto, luego lo que el usuario ya ha predicho en todas a la vez.
        Map<Long, List<Long>> openMatches = new HashMap<>();
        for (League league : leagues) {
            Edition edition = editions.get(league.getId());
            Prediction prediction = predictions.get(league.getId());
            if (!pool(league) || prediction == null || !countsPending(edition)) continue;
            openMatches.put(league.getId(), openMatches(edition, now,
                    plain(edition) ? shared::unfinishedIn : id -> matchRepository.findUnfinishedStartingBetween(id,
                            now.minus(LIVE_WINDOW), now.plus(LOOKAHEAD)),
                    plain(edition) ? shared::calendarOf : matchRepository::findByCompetitionId));
        }
        Set<Long> answeringPredictions = new HashSet<>();
        Set<Long> openIds = new HashSet<>();
        openMatches.forEach((leagueId, open) -> {
            if (open.isEmpty()) return;
            answeringPredictions.add(predictions.get(leagueId).getId());
            openIds.addAll(open);
        });
        Map<Long, Set<Long>> answered = new HashMap<>();
        if (!answeringPredictions.isEmpty()) {
            for (Object[] pair : matchPredictionRepository.findAnsweredPairs(answeringPredictions, openIds)) {
                answered.computeIfAbsent((Long) pair[0], id -> new HashSet<>()).add((Long) pair[1]);
            }
        }

        Map<Long, LeagueSummaryDTO.NextPoker> nextPoker = nextPoker(leagues, now);
        return leagues.stream()
                .map(league -> {
                    if (!pool(league)) return new LeagueSummaryDTO(league.getId(), null, null, 0, 0, false,
                            nextPoker.get(league.getId()));
                    Edition edition = editions.get(league.getId());
                    Prediction prediction = predictions.get(league.getId());
                    List<Long> open = openMatches.getOrDefault(league.getId(), List.of());
                    int pending = prediction == null ? pendingWithoutPrediction(edition, now, shared)
                            : (int) Math.max(0, open.size() - open.stream()
                                    .filter(answered.getOrDefault(prediction.getId(), Set.of())::contains).count());
                    if (zonesPending(edition, prediction, now)) pending++;
                    return summary(league.getId(), edition, prediction, pending,
                            plain(edition) ? shared.open : null, now);
                })
                .toList();
    }

    /** De cada liga de póker, el torneo en juego o el próximo desde hoy. */
    private Map<Long, LeagueSummaryDTO.NextPoker> nextPoker(List<League> leagues, Instant now) {
        List<Long> ids = leagues.stream().filter(League::isPoker).map(League::getId).toList();
        Map<Long, LeagueSummaryDTO.NextPoker> next = new HashMap<>();
        if (ids.isEmpty()) return next;
        for (Object[] row : pokerSessionRepository.findUpcoming(ids, AppTime.day(now))) {
            next.putIfAbsent((Long) row[0],
                    new LeagueSummaryDTO.NextPoker((LocalDate) row[1], (LocalTime) row[2], row[3] != null));
        }
        return next;
    }

    /** Lo que se lee una vez para todas las ligas del usuario. */
    private final class Shared {
        /** Competiciones con algún partido por jugar. */
        Set<Long> open = Set.of();
        /** Partidos sin terminar de la ventana de pendientes, por competición. */
        final Map<Long, List<Match>> unfinished = new HashMap<>();
        /** Calendarios enteros (solo en ligas que cierran por jornada o por día), por competición. */
        final Map<Long, List<Match>> calendars = new HashMap<>();

        List<Match> unfinishedIn(Long competitionId) {
            return unfinished.getOrDefault(competitionId, List.of());
        }

        List<Match> calendarOf(Long competitionId) {
            return calendars.computeIfAbsent(competitionId, matchRepository::findByCompetitionId);
        }
    }

    /** Sin predicción propia, todos los partidos abiertos están pendientes. */
    private int pendingWithoutPrediction(Edition edition, Instant now, Shared shared) {
        if (!countsPending(edition)) return 0;
        return plain(edition)
                ? openMatches(edition, now, shared::unfinishedIn, shared::calendarOf).size()
                : pendingPredictions(edition, null, now);
    }

    private LeagueSummaryDTO summary(Long groupId, Edition edition, Prediction prediction, int pending,
                                     Set<Long> openCompetitions, Instant now) {
        List<ParticipantScoreDTO> ranking = leaderboardService.getLeaderboard(groupId);
        ParticipantScoreDTO mine = prediction == null ? null : ranking.stream()
                .filter(row -> Objects.equals(row.getId(), prediction.getId()))
                .findFirst().orElse(null);
        // Igual que la clasificación: quien tiene la cuota pendiente no tiene puesto ni cuenta, y los empates
        // comparten puesto sin saltarse números.
        List<ParticipantScoreDTO> paid = ranking.stream().filter(row -> !row.isPending()).toList();
        Integer rank = null;
        Integer points = null;
        if (mine != null) {
            points = mine.getTotal();
            if (!mine.isPending()) {
                rank = 1 + (int) paid.stream().mapToInt(ParticipantScoreDTO::getTotal)
                        .filter(total -> total > mine.getTotal()).distinct().count();
            }
        }
        return new LeagueSummaryDTO(groupId, rank, points, paid.size(), pending,
                leagueClosure.isFinished(edition, now, openCompetitions));
    }

    /** Temporada completa: las zonas de la clasificación, abiertas y sin acabar, cuentan como una predicción más. */
    private boolean zonesPending(Edition edition, Prediction prediction, Instant now) {
        if (edition == null || edition.isLocked() || !edition.playsPhase(app.porrapp.model.SeasonPhase.STANDINGS)) {
            return false;
        }
        var data = prediction == null ? null : prediction.getBracketData();
        return seasonStandingsService.incomplete(edition, data == null ? null : data.getStandings(), now);
    }

    /** Si la liga cuenta partidos pendientes: solo las de jornadas con la porra aún abierta. */
    private static boolean countsPending(Edition edition) {
        return edition != null && (edition.getPoolFormat() == PoolFormat.MATCH_DAY
                || edition.playsPhase(app.porrapp.model.SeasonPhase.MATCHDAYS)) && !edition.isLocked()
                && edition.getCompetition() != null;
    }

    /**
     * Partidos de la jornada en curso que aún admiten predicción y el usuario no ha predicho. La jornada en curso es la del primer partido sin terminar (aunque ya se esté jugando):
     * la siguiente no avisa hasta que acabe esta. Un aplazado de una jornada anterior también cuenta.
     */
    int pendingPredictions(Edition edition, Prediction prediction, Instant now) {
        if (!countsPending(edition)) return 0;
        List<Long> open = openMatches(edition, now,
                id -> matchRepository.findUnfinishedStartingBetween(id, now.minus(LIVE_WINDOW), now.plus(LOOKAHEAD)),
                matchRepository::findByCompetitionId);
        if (open.isEmpty()) return 0;
        if (prediction == null) return open.size();
        long predicted = matchPredictionRepository.findByPredictionIdAndMatchIdIn(prediction.getId(), open).stream()
                .filter(mp -> mp.getHomeScore() != null || mp.getPredictionSign() != null)
                .count();
        return (int) Math.max(0, open.size() - predicted);
    }

    /**
     * Los partidos de la jornada en curso que aún se pueden predecir, los mismos que enseña el inicio de la liga,
     * y los que se cierran en la próxima semana.
     *
     * @param unfinished partidos sin terminar de una competición en la ventana de pendientes
     * @param calendar   calendario entero de una competición, para los cierres por jornada o por día
     */
    private List<Long> openMatches(Edition edition, Instant now, Function<Long, List<Match>> unfinished,
                                   Function<Long, List<Match>> calendar) {
        // Se mira también el último día para dar con el partido en directo que marca la jornada en curso.
        Instant deadline = now.plus(PENDING_WINDOW);
        List<Match> sinceStart = MatchSelectionService.competitionIds(matchSelectionService, edition).stream()
                .flatMap(id -> unfinished.apply(id).stream())
                .filter(m -> !MatchdayLock.awaitingTeams(m))
                .toList();
        if (MatchSelectionService.selects(edition)) sinceStart = matchSelectionService.filter(edition, sinceStart);
        List<Match> unfinishedMatches = sinceStart;
        Integer current = unfinishedMatches.stream()
                .filter(m -> m.getMatchDate() != null)
                .min(Comparator.comparing(Match::getMatchDate))
                .map(m -> MatchRound.matchdayNumber(MatchRound.label(edition, m)))
                .orElse(null);
        List<Match> upcoming = unfinishedMatches.stream()
                .filter(m -> m.getMatchDate() != null && m.getMatchDate().isAfter(now))
                .filter(m -> m.getStatus() == null || m.getStatus().isOpenForPrediction())
                .filter(m -> {
                    Integer number = MatchRound.matchdayNumber(MatchRound.label(edition, m));
                    return current == null || number == null || number <= current;
                })
                .toList();
        if (upcoming.isEmpty()) return List.of();
        Map<Long, Instant> lockTimes = MatchdayLock.lockTimes(edition, upcoming,
                MatchdayLock.needsWholeCalendar(edition)
                        ? MatchSelectionService.leagueCalendar(matchSelectionService, edition, calendar) : upcoming);
        Predicate<Match> open = m -> {
            Instant lock = lockTimes.getOrDefault(m.getId(), m.getMatchDate());
            return lock == null || lock.isAfter(now);
        };
        String round = upcoming.stream().filter(open).min(Comparator.comparing(Match::getMatchDate))
                .map(m -> MatchRound.label(edition, m)).orElse(null);
        return upcoming.stream().filter(open)
                .filter(m -> {
                    Instant lock = lockTimes.getOrDefault(m.getId(), m.getMatchDate());
                    return lock == null || lock.isBefore(deadline)
                            || round != null && round.equals(MatchRound.label(edition, m));
                })
                .map(Match::getId)
                .toList();
    }
}
