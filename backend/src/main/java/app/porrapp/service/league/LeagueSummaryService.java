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
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchDateChangeRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PokerSessionRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.SurvivorLeftPickRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.util.AppTime;
import app.porrapp.util.MatchRound;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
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

    /** Sin nada en {@link #LOOKAHEAD} (liga creada en verano), hasta dónde se busca la primera jornada. */
    static final Duration FAR_LOOKAHEAD = Duration.ofDays(365);

    /** Cuánto atrás se miran las predicciones propias para saber si se predijo algo en la jornada en curso. */
    static final Duration PICKS_WINDOW = Duration.ofDays(30);

    private final LeagueService leagueService;
    private final LeaderboardService leaderboardService;
    private final UserAccountRepository userAccountRepository;
    private final EditionRepository editionRepository;
    private final MatchRepository matchRepository;
    private final PredictionRepository predictionRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final MatchDateChangeRepository matchDateChangeRepository;
    private final MatchSelectionService matchSelectionService;
    private final LeagueClosure leagueClosure;
    private final SeasonStandingsService seasonStandingsService;
    private final PokerSessionRepository pokerSessionRepository;
    private final SurvivorLeftPickRepository leftPickRepository;
    private final PlatformTransactionManager transactions;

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

    /**
     * Las clasificaciones se piden antes y fuera de la transacción del resumen: dentro, Hibernate les daría las porras
     * y partidos que el resumen ya hubiera leído, y con un resultado guardado entre medias quedarían en la caché de
     * toda la liga con los puntos de antes. Así, además, nunca hace falta más de una conexión para las dos cosas.
     */
    public List<LeagueSummaryDTO> summaries(String email) {
        List<League> leagues = leagueService.getUserLeagues(email);
        if (leagues.isEmpty()) return List.of();
        Map<Long, List<ParticipantScoreDTO>> rankings = new HashMap<>();
        for (League league : leagues) {
            if (pool(league)) rankings.put(league.getId(), leaderboardService.getLeaderboard(league.getId()));
        }
        TransactionTemplate readOnly = new TransactionTemplate(transactions);
        readOnly.setReadOnly(true);
        return readOnly.execute(status -> summaries(email, leagues, rankings));
    }

    private List<LeagueSummaryDTO> summaries(String email, List<League> leagues,
                                             Map<Long, List<ParticipantScoreDTO>> rankings) {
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
            // Con partidos por jugar, pero ninguno cerca: la primera jornada está más lejos.
            Set<Long> resting = pendingCompetitions.stream().filter(shared.open::contains)
                    .filter(id -> !shared.unfinished.containsKey(id)).collect(Collectors.toSet());
            if (!resting.isEmpty()) {
                matchRepository.findUnfinishedStartingBetweenIn(resting, now.plus(LOOKAHEAD), now.plus(FAR_LOOKAHEAD))
                        .forEach(match -> shared.unfinished.computeIfAbsent(match.getCompetition().getId(),
                                id -> new ArrayList<>()).add(match));
            }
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
        Map<Long, Due> dues = new HashMap<>();
        // Lo que cerró para sí mismo quien administra una competición propia no se le pide.
        Set<Long> frozen = leagues.stream().map(league -> editions.get(league.getId()))
                .anyMatch(edition -> countsPending(edition) && edition.getCompetition().getOwnerLeague() != null)
                ? matchDateChangeRepository.findMatchIdsByEmail(email) : Set.of();
        for (League league : leagues) {
            Edition edition = editions.get(league.getId());
            if (!pool(league) || !countsPending(edition)) continue;
            Due due = plain(edition) ? due(edition, now, shared::unfinishedIn, shared::calendarOf) : ownDue(edition, now);
            dues.put(league.getId(), frozen.isEmpty() ? due : due.without(frozen));
        }
        Set<Long> answeringPredictions = new HashSet<>();
        Set<Long> openIds = new HashSet<>();
        Set<Long> pickedPredictions = new HashSet<>();
        dues.forEach((leagueId, due) -> {
            Prediction prediction = predictions.get(leagueId);
            if (prediction == null) return;
            if (due.current() != null && (due.open().isEmpty() || survivor(editions.get(leagueId)))) {
                pickedPredictions.add(prediction.getId());
            }
            if (due.open().isEmpty() && due.next().isEmpty()) return;
            answeringPredictions.add(prediction.getId());
            openIds.addAll(due.open().isEmpty() ? due.next() : due.open());
        });
        Map<Long, Set<Long>> answered = new HashMap<>();
        if (!answeringPredictions.isEmpty()) {
            for (Object[] pair : matchPredictionRepository.findAnsweredPairs(answeringPredictions, openIds)) {
                answered.computeIfAbsent((Long) pair[0], id -> new HashSet<>()).add((Long) pair[1]);
            }
        }
        Map<Long, List<Match>> picked = new HashMap<>();
        if (!pickedPredictions.isEmpty()) {
            for (Object[] pair : matchPredictionRepository.findAnsweredMatchesSince(pickedPredictions,
                    now.minus(PICKS_WINDOW))) {
                picked.computeIfAbsent((Long) pair[0], id -> new ArrayList<>()).add((Match) pair[1]);
            }
        }
        // Superviviente: quien no ha elegido nunca también puede estar eliminado, y sin porra se le busca por cuenta.
        Long userId = dues.keySet().stream().anyMatch(id -> survivor(editions.get(id)))
                ? userAccountRepository.findByGoogleEmail(email).map(UserAccount::getId).orElse(null) : null;
        // Y quien salió y volvió con su elección de la jornada en curso ya cerrada no tiene nada que elegir.
        Set<Long> pickedBeforeLeaving = userId == null ? Set.of() : leftPickRepository.findByIdUserId(userId).stream()
                .filter(pick -> pick.getMatchId() != null && dues.containsKey(pick.getId().getLeagueId())
                        && pick.getId().getRound().equals(dues.get(pick.getId().getLeagueId()).current()))
                .map(pick -> pick.getId().getLeagueId()).collect(Collectors.toSet());

        Map<Long, LeagueSummaryDTO.NextPoker> nextPoker = nextPoker(email, leagues, now);
        return leagues.stream()
                .map(league -> {
                    if (!pool(league)) return new LeagueSummaryDTO(league.getId(), null, null, 0, 0, false, false,
                            nextPoker.get(league.getId()), null);
                    Edition edition = editions.get(league.getId());
                    Prediction prediction = predictions.get(league.getId());
                    List<ParticipantScoreDTO> ranking = rankings.get(league.getId());
                    ParticipantScoreDTO mine = prediction == null ? null : ranking.stream()
                            .filter(row -> Objects.equals(row.getId(), prediction.getId()))
                            .findFirst().orElse(null);
                    Due due = dues.get(league.getId());
                    Progress progress;
                    if (survivor(edition) && (mine != null ? mine.isEliminated() : userId != null && ranking.stream()
                            .anyMatch(row -> userId.equals(row.getUserId()) && row.isEliminated()))) {
                        progress = new Progress(0, false);
                    } else if (pickedBeforeLeaving.contains(league.getId())) {
                        progress = new Progress(0, true);
                    } else if (due == null || due.current() == null) {
                        // Sin jornada en curso (todo jugado) no queda nada: puntuar es haber predicho.
                        progress = new Progress(0, mine != null && mine.getTotal() > 0);
                    } else {
                        Long predictionId = prediction == null ? null : prediction.getId();
                        progress = progress(edition, due, answered.getOrDefault(predictionId, Set.of()),
                                picked.getOrDefault(predictionId, List.of()));
                    }
                    // Lo próximo que se cierra de lo que aún puede cambiar: con la jornada ya jugada para él, nada.
                    Instant nextLock = due == null || due.current() == null ? null
                            : nextLock(edition, due, progress, pickedBeforeLeaving.contains(league.getId()),
                                    picked.getOrDefault(prediction == null ? null : prediction.getId(), List.of()));
                    if (zonesPending(edition, prediction, now)) progress = new Progress(progress.pending() + 1, false);
                    return summary(league.getId(), edition, mine, ranking, progress,
                            plain(edition) ? shared.open : null, now, earliest(nextLock, zonesLock(edition, now)));
                })
                .toList();
    }

    /** De cada liga de póker, el torneo en juego o el próximo desde hoy. */
    private Map<Long, LeagueSummaryDTO.NextPoker> nextPoker(String email, List<League> leagues, Instant now) {
        List<Long> ids = leagues.stream().filter(League::isPoker).map(League::getId).toList();
        Map<Long, LeagueSummaryDTO.NextPoker> next = new HashMap<>();
        if (ids.isEmpty()) return next;
        // El día de cada torneo es el de donde se juega: por la tarde en América, en Madrid ya es mañana.
        ZoneId zone = userAccountRepository.findByGoogleEmail(email).map(UserAccount::getZone).orElse(AppTime.ZONE);
        for (Object[] row : pokerSessionRepository.findUpcoming(ids, LocalDate.ofInstant(now, zone))) {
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

    /** Los partidos de la liga que elige los suyos o junta competiciones: se leen aparte. */
    private Due ownDue(Edition edition, Instant now) {
        Due due = due(edition, now,
                id -> matchRepository.findUnfinishedStartingBetween(id, now.minus(LIVE_WINDOW), now.plus(LOOKAHEAD)),
                matchRepository::findByCompetitionId);
        return due.current() != null ? due : due(edition, now,
                id -> matchRepository.findUnfinishedStartingBetween(id, now.plus(LOOKAHEAD), now.plus(FAR_LOOKAHEAD)),
                matchRepository::findByCompetitionId);
    }

    /**
     * @param pending   predicciones que faltan
     * @param completed no falta ninguna y hay algo predicho: haber llegado con todo cerrado no es completar nada
     */
    private record Progress(int pending, boolean completed) {}

    /**
     * Lo que falta en la jornada en curso o, si en ella ya no se puede predecir y no se predijo nada (una liga
     * creada con la jornada empezada), en la siguiente abierta. Quien sí predijo la jornada en curso no recibe
     * avisos de la siguiente hasta que acabe. En superviviente basta un equipo por jornada.
     */
    private static Progress progress(Edition edition, Due due, Set<Long> answered, List<Match> picked) {
        boolean pickedCurrent = picked.stream().anyMatch(m -> due.current().equals(MatchRound.label(edition, m)));
        if (pickedCurrent && (survivor(edition) || due.open().isEmpty())) return new Progress(0, true);
        List<Long> open = due.open().isEmpty() ? due.next() : due.open();
        int missing = (int) open.stream().filter(id -> !answered.contains(id)).count();
        if (survivor(edition)) missing = missing < open.size() ? 0 : Math.min(1, missing);
        return new Progress(missing, !open.isEmpty() && missing == 0);
    }

    /** Cuándo se cierra lo primero de lo que esa persona aún puede poner o cambiar; null si no le queda nada abierto. */
    private static Instant nextLock(Edition edition, Due due, Progress progress, boolean pickedBeforeLeaving,
                                    List<Match> picked) {
        // Eliminado, o con la elección de la jornada en curso hecha antes de salir y volver.
        if (survivor(edition) && (pickedBeforeLeaving || progress.pending() == 0 && !progress.completed())) return null;
        List<Match> current = picked.stream()
                .filter(m -> due.current().equals(MatchRound.label(edition, m))).toList();
        // Su equipo ya juega, o predijo la jornada en curso y está cerrada: hasta la siguiente no hay nada que hacer.
        if (!current.isEmpty() && (survivor(edition) ? current.stream().noneMatch(m -> due.open().contains(m.getId()))
                : due.open().isEmpty())) return null;
        return (due.open().isEmpty() ? due.next() : due.open()).stream().map(due.locks()::get)
                .filter(Objects::nonNull).min(Comparator.naturalOrder()).orElse(null);
    }

    /** Temporada completa: cuándo se cierran las zonas de la clasificación, si aún están abiertas. */
    private Instant zonesLock(Edition edition, Instant now) {
        if (edition == null || edition.isLocked() || !edition.playsPhase(app.porrapp.model.SeasonPhase.STANDINGS)) {
            return null;
        }
        Instant lockAt = seasonStandingsService.lockAt(edition);
        return lockAt != null && lockAt.isAfter(now) ? lockAt : null;
    }

    private static Instant earliest(Instant a, Instant b) {
        return a == null || b != null && b.isBefore(a) ? b : a;
    }

    private LeagueSummaryDTO summary(Long groupId, Edition edition, ParticipantScoreDTO mine,
                                     List<ParticipantScoreDTO> ranking, Progress progress,
                                     Set<Long> openCompetitions, Instant now, Instant nextLockAt) {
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
        return new LeagueSummaryDTO(groupId, rank, points, paid.size(), progress.pending(),
                leagueClosure.isFinished(edition, now, openCompetitions), progress.completed(), null, nextLockAt);
    }

    /** Temporada completa: las zonas de la clasificación, abiertas y sin acabar, cuentan como una predicción más. */
    private boolean zonesPending(Edition edition, Prediction prediction, Instant now) {
        if (edition == null || edition.isLocked() || !edition.playsPhase(app.porrapp.model.SeasonPhase.STANDINGS)) {
            return false;
        }
        var data = prediction == null ? null : prediction.getBracketData();
        return seasonStandingsService.incomplete(edition, data == null ? null : data.getStandings(), now);
    }

    /** Si la liga cuenta lo que falta partido a partido: las de jornadas y superviviente. */
    private static boolean countsPending(Edition edition) {
        return edition != null && (edition.getPoolFormat() == PoolFormat.MATCH_DAY || survivor(edition)
                || edition.playsPhase(app.porrapp.model.SeasonPhase.MATCHDAYS)) && edition.getCompetition() != null;
    }

    private static boolean survivor(Edition edition) {
        return edition != null && edition.getPoolFormat() == PoolFormat.SURVIVOR;
    }

    /**
     * Lo que se puede predecir en una liga.
     *
     * @param current jornada en curso: la del primer partido sin terminar, aunque ya se esté jugando; null sin ninguno
     * @param open    partidos abiertos de la jornada en curso, con los de otras que se juegan con ella
     * @param next    partidos abiertos de la siguiente jornada que tenga alguno
     * @param locks   cuándo se cierra cada partido abierto
     */
    private record Due(String current, List<Long> open, List<Long> next, Map<Long, Instant> locks) {
        Due without(Set<Long> closed) {
            return new Due(current, open.stream().filter(id -> !closed.contains(id)).toList(),
                    next.stream().filter(id -> !closed.contains(id)).toList(), locks);
        }
    }

    /**
     * Los partidos de la jornada en curso que aún se pueden predecir, los mismos que enseña el inicio de la liga,
     * y los que se cierran en la próxima semana; y los de la siguiente jornada abierta. Un aplazado de una
     * jornada anterior también cuenta. En superviviente, solo los de cada jornada.
     *
     * @param unfinished partidos sin terminar de una competición en la ventana de pendientes
     * @param calendar   calendario entero de una competición, para los cierres por jornada o por día
     */
    private Due due(Edition edition, Instant now, Function<Long, List<Match>> unfinished,
                    Function<Long, List<Match>> calendar) {
        // Se mira también el último día para dar con el partido en directo que marca la jornada en curso.
        Instant deadline = now.plus(PENDING_WINDOW);
        List<Match> sinceStart = MatchSelectionService.competitionIds(matchSelectionService, edition).stream()
                .flatMap(id -> unfinished.apply(id).stream())
                .filter(m -> m.getMatchDate() != null && !MatchdayLock.awaitingTeams(m))
                .toList();
        if (MatchSelectionService.selects(edition)) sinceStart = matchSelectionService.filter(edition, sinceStart);
        Function<Match, String> label = m -> MatchRound.label(edition, m);
        String current = sinceStart.stream().min(Comparator.comparing(Match::getMatchDate)).map(label).orElse(null);
        // Con la inscripción cerrada solo queda saber qué jornada está en curso.
        if (current == null || edition.isLocked()) return new Due(current, List.of(), List.of(), Map.of());
        List<Match> upcoming = sinceStart.stream()
                .filter(m -> m.getMatchDate().isAfter(now))
                .filter(m -> m.getStatus() == null || m.getStatus().isOpenForPrediction())
                .toList();
        if (upcoming.isEmpty()) return new Due(current, List.of(), List.of(), Map.of());
        Map<Long, Instant> lockTimes = MatchdayLock.lockTimes(edition, upcoming,
                MatchdayLock.needsWholeCalendar(edition)
                        ? MatchSelectionService.leagueCalendar(matchSelectionService, edition, calendar) : upcoming);
        Predicate<Match> open = m -> {
            Instant lock = lockTimes.getOrDefault(m.getId(), m.getMatchDate());
            return lock == null || lock.isAfter(now);
        };
        List<Match> available = upcoming.stream().filter(open).sorted(Comparator.comparing(Match::getMatchDate)).toList();
        Integer number = MatchRound.matchdayNumber(current);
        // Los adelantados de una jornada posterior van con la actual si se juegan antes de que acabe.
        Instant end = sinceStart.stream().filter(m -> current.equals(label.apply(m))).map(Match::getMatchDate)
                .max(Comparator.naturalOrder()).orElse(now);
        Predicate<Match> withCurrent = m -> {
            if (survivor(edition)) return current.equals(label.apply(m));
            Integer other = MatchRound.matchdayNumber(label.apply(m));
            return number == null || other == null || other <= number || !m.getMatchDate().isAfter(end);
        };
        List<Match> around = available.stream().filter(withCurrent).toList();
        String round = around.stream().map(label).filter(current::equals).findFirst()
                .orElseGet(() -> around.stream().findFirst().map(label).orElse(null));
        List<Long> openNow = around.stream()
                .filter(m -> {
                    Instant lock = lockTimes.getOrDefault(m.getId(), m.getMatchDate());
                    return lock == null || lock.isBefore(deadline) || round.equals(label.apply(m));
                })
                .map(Match::getId)
                .toList();
        String following = available.stream().filter(withCurrent.negate())
                .min(Comparator.comparingInt(m -> Objects.requireNonNullElse(
                        MatchRound.matchdayNumber(label.apply(m)), Integer.MAX_VALUE)))
                .map(label).orElse(null);
        List<Long> next = following == null ? List.of() : available.stream()
                .filter(m -> following.equals(label.apply(m))).map(Match::getId).toList();
        Map<Long, Instant> locks = new HashMap<>();
        available.forEach(m -> locks.put(m.getId(), lockTimes.getOrDefault(m.getId(), m.getMatchDate())));
        return new Due(current, openNow, next, locks);
    }
}
