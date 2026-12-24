package app.porrapp.service.prediction;

import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Caso 46: el proveedor cambia la hora de un partido oficial que ya se había cerrado. */
class LockHistoryTest {
    private static final Instant KICKOFF = AppTime.fromLocal(LocalDateTime.of(2026, 11, 7, 20, 0));
    private static final Duration MINUTE = Duration.ofMinutes(1);
    private static final Duration HOUR = Duration.ofHours(1);
    private static final Duration DAY = Duration.ofDays(1);

    private static Match match(long id, String round, Instant date) {
        return Match.builder().id(id).round(round).matchDate(date).status(MatchStatusNormalized.SCHEDULED).build();
    }

    private static Edition edition(PredictionLockMode mode, int offset) {
        return Edition.builder().poolFormat(PoolFormat.MATCH_DAY).lockMode(mode).lockOffsetMinutes(offset)
                .createdAt(KICKOFF.minus(Duration.ofDays(60))).build();
    }

    private static Instant lock(Edition edition, Match match, Match... others) {
        List<Match> calendar = new ArrayList<>(List.of(others));
        calendar.add(match);
        return MatchdayLock.lockTimes(edition, List.of(match), calendar).get(match.getId());
    }

    @Test
    @DisplayName("Un retraso con el partido ya cerrado no lo abre; a las seis horas justas, sí")
    void onlyARealPostponementReopens() {
        Edition edition = edition(PredictionLockMode.PER_MATCH, 0);
        Match delayed = match(1, "Jornada 1", KICKOFF);
        delayed.moveByProvider(KICKOFF.plus(Duration.ofHours(6)).minusSeconds(1), KICKOFF.plus(MINUTE));
        assertEquals(KICKOFF, lock(edition, delayed));

        Match postponed = match(1, "Jornada 1", KICKOFF);
        postponed.moveByProvider(KICKOFF.plus(Duration.ofHours(6)), KICKOFF.plus(MINUTE));
        assertEquals(KICKOFF.plus(Duration.ofHours(6)), lock(edition, postponed));
    }

    @Test
    @DisplayName("Repasar solo los partidos relacionados da lo mismo que repasar toda la temporada")
    void replayingRelatedMatchesEqualsReplayingAll() {
        Random random = new Random(7);
        for (int round = 0; round < 600; round++) {
            PredictionLockMode mode = List.of(PredictionLockMode.PER_MATCH, PredictionLockMode.PER_DAY,
                    PredictionLockMode.PER_ROUND).get(round % 3);
            Edition edition = edition(mode, random.nextInt(3) * 60);
            List<Match> calendar = new ArrayList<>();
            for (int i = 0; i < 12; i++) {
                calendar.add(match(i + 1, "Jornada " + (i / 4 + 1), KICKOFF.plus(Duration.ofHours(random.nextInt(24 * 9)))));
            }
            Instant now = KICKOFF.minus(DAY);
            for (int change = 0; change < 10; change++) {
                now = now.plus(Duration.ofHours(random.nextInt(30)));
                Match moved = calendar.get(random.nextInt(calendar.size()));
                moved.moveByProvider(moved.getMatchDate().plus(Duration.ofHours(random.nextInt(60) - 20)), now);
            }
            Map<Long, Instant> whole = MatchdayLock.replay(edition, calendar, calendar.size());
            assertEquals(whole, MatchdayLock.lockTimes(edition, calendar, calendar), mode + " " + round);
            Match one = calendar.get(random.nextInt(calendar.size()));
            assertEquals(whole.get(one.getId()), MatchdayLock.lockTimes(edition, List.of(one), calendar).get(one.getId()));
        }
    }

    @Test
    @DisplayName("Cambiar la hora antes del cierre lo mueve, como siempre, y cuenta el margen de cada liga")
    void theMarginOfEachLeagueDecides() {
        Match match = match(1, "Jornada 1", KICKOFF);
        match.moveByProvider(KICKOFF.plus(HOUR), KICKOFF.minus(Duration.ofMinutes(30)));

        assertEquals(KICKOFF.plus(HOUR), lock(edition(PredictionLockMode.PER_MATCH, 0), match));
        assertEquals(KICKOFF.minus(HOUR), lock(edition(PredictionLockMode.PER_MATCH, 60), match));
    }

    @Test
    @DisplayName("Varios retrasos seguidos se cuentan desde la hora que lo cerró")
    void delaysAddUp() {
        Edition edition = edition(PredictionLockMode.PER_MATCH, 0);
        Match match = match(1, "Jornada 1", KICKOFF);
        match.moveByProvider(KICKOFF.plus(HOUR.multipliedBy(4)), KICKOFF.plus(MINUTE));
        match.moveByProvider(KICKOFF.plus(HOUR), KICKOFF.plus(MINUTE.multipliedBy(2)));
        assertEquals(KICKOFF, lock(edition, match));
        match.moveByProvider(KICKOFF.plus(HOUR.multipliedBy(8)), KICKOFF.plus(MINUTE.multipliedBy(3)));
        assertEquals(KICKOFF.plus(HOUR.multipliedBy(8)), lock(edition, match));
    }

    @Test
    @DisplayName("Lo que pasó antes de crear la liga no cuenta: nadie había visto nada")
    void changesBeforeTheLeagueDoNotCount() {
        Match match = match(1, "Jornada 1", KICKOFF);
        match.moveByProvider(KICKOFF.plus(HOUR), KICKOFF.plus(MINUTE));
        Edition edition = edition(PredictionLockMode.PER_MATCH, 0);
        edition.setCreatedAt(KICKOFF.plus(MINUTE.multipliedBy(5)));
        assertEquals(KICKOFF.plus(HOUR), lock(edition, match));
    }

    @Test
    @DisplayName("Por jornada y por día, aplazar el partido que cerró no abre los demás")
    void theRestOfTheGroupStaysClosed() {
        for (PredictionLockMode mode : List.of(PredictionLockMode.PER_ROUND, PredictionLockMode.PER_DAY)) {
            Match first = match(1, "Jornada 1", KICKOFF.minus(HOUR.multipliedBy(6)));
            Match last = match(2, "Jornada 1", KICKOFF);
            Instant closed = first.getMatchDate();
            first.moveByProvider(KICKOFF.plus(DAY.multipliedBy(3)), closed.plus(MINUTE));
            assertEquals(closed, lock(edition(mode, 0), last, first), mode.name());
        }
    }

    @Test
    @DisplayName("Por día, un retraso que pasa de medianoche no lo saca del día ya cerrado")
    void crossingMidnightDoesNotReopen() {
        Match first = match(1, "Jornada 1", KICKOFF.minus(HOUR.multipliedBy(6)));
        Match late = match(2, "Jornada 1", KICKOFF.plus(HOUR.multipliedBy(3)));
        late.moveByProvider(KICKOFF.plus(HOUR.multipliedBy(5)), KICKOFF);
        assertEquals(first.getMatchDate(), lock(edition(PredictionLockMode.PER_DAY, 0), late, first));
    }

    @Test
    @DisplayName("Con cambios al azar, nada cerrado se abre si su hora no se va seis horas")
    void nothingClosedReopens() {
        Random random = new Random(46);
        for (int round = 0; round < 300; round++) {
            for (PredictionLockMode mode : List.of(PredictionLockMode.PER_MATCH, PredictionLockMode.PER_DAY, PredictionLockMode.PER_ROUND)) {
                Edition edition = edition(mode, random.nextInt(3) * 60);
                List<Match> calendar = new ArrayList<>();
                for (int i = 0; i < 6; i++) {
                    calendar.add(match(i, "Jornada " + i / 3, KICKOFF.plus(Duration.ofMinutes(random.nextInt(4000)))));
                }
                Map<Long, Instant> closedDate = new java.util.HashMap<>();
                Instant now = KICKOFF.minus(DAY);
                for (int step = 0; step < 12; step++) {
                    now = now.plus(Duration.ofMinutes(random.nextInt(600)));
                    note(edition, calendar, now, closedDate);
                    Match moved = calendar.get(random.nextInt(calendar.size()));
                    Instant date = moved.getMatchDate().plus(Duration.ofMinutes(random.nextInt(900) - 200));
                    moved.moveByProvider(date, now);
                    Instant was = closedDate.get(moved.getId());
                    if (was != null && !date.isBefore(was.plus(LockHistory.POSTPONED))) closedDate.remove(moved.getId());
                    Map<Long, Instant> locks = MatchdayLock.lockTimes(edition, calendar, calendar);
                    for (Long id : closedDate.keySet()) assertFalse(locks.get(id).isAfter(now), mode + " " + round);
                }
            }
        }
    }

    private static void note(Edition edition, List<Match> calendar, Instant now, Map<Long, Instant> closedDate) {
        Map<Long, Instant> locks = MatchdayLock.lockTimes(edition, calendar, calendar);
        for (Match match : calendar) {
            if (!locks.get(match.getId()).isAfter(now)) closedDate.putIfAbsent(match.getId(), match.getMatchDate());
        }
    }

    @Test
    @DisplayName("Cuadros: ni el retraso ni el aplazamiento del primer cruce abren los otros")
    void drawnTiesStayClosed() {
        tiesStayClosed("TOURNAMENT");
        tiesStayClosed(null);
    }

    /** Sin formato de torneo no se sortea ronda a ronda, y sus cruces van por fecha: el aplazado pasa al final. */
    private static void tiesStayClosed(String format) {
        for (PredictionLockMode mode : List.of(PredictionLockMode.PER_ROUND, PredictionLockMode.PER_MATCH)) {
            Match first = tie(1, "A", "B", KICKOFF);
            Match second = tie(2, "C", "D", KICKOFF.plus(DAY));
            Edition edition = bracket(mode);
            edition.getCompetition().setFormatType(format);
            boolean perRound = mode == PredictionLockMode.PER_ROUND;

            first.moveByProvider(KICKOFF.plus(HOUR), KICKOFF.plus(MINUTE));
            assertEquals(List.of(true, perRound), picks(edition, first, second, KICKOFF.plus(MINUTE.multipliedBy(2))));

            first.moveByProvider(KICKOFF.plus(DAY.multipliedBy(7)), KICKOFF.plus(MINUTE.multipliedBy(3)));
            assertEquals(format == null ? List.of(perRound, false) : List.of(false, perRound), picks(edition, first, second, KICKOFF.plus(MINUTE.multipliedBy(4))));
        }
    }

    private static Match tie(long id, String home, String away, Instant date) {
        return match(id, "sf", date).toBuilder().homeTeam(Team.builder().id(id * 10).name(home).build())
                .awayTeam(Team.builder().id(id * 10 + 1).name(away).build()).build();
    }

    private static Edition bracket(PredictionLockMode mode) {
        Competition cup = Competition.builder().id(9L).name("NBA").externalId(Competition.NBA_EXTERNAL_ID).build();
        Edition edition = edition(mode, 0);
        edition.setCompetition(cup);
        edition.setPoolFormat(PoolFormat.KNOCKOUTS_ONLY);
        return edition;
    }

    private static List<Boolean> picks(Edition edition, Match first, Match second, Instant now) {
        MatchRepository matches = mock(MatchRepository.class);
        when(matches.findByCompetitionId(9L)).thenReturn(List.of(first, second));
        CustomLockService service = new CustomLockService(matches, mock(TeamRepository.class),
                mock(CompetitionTeamRepository.class), mock(EditionRepository.class));
        service.setClock(Clock.fixed(now, CustomLockService.ZONE));
        return service.state(edition).picks().get(0);
    }

    @Test
    @DisplayName("Zonas de temporada: siguen cerradas con el primer partido retrasado")
    void standingsStayClosed() {
        Edition edition = bracket(PredictionLockMode.PER_MATCH);
        edition.setPoolFormat(PoolFormat.SEASON);
        edition.setSeasonPhases(EnumSet.of(SeasonPhase.STANDINGS));
        Match first = match(1, "Jornada 1", KICKOFF);
        MatchRepository matches = mock(MatchRepository.class);
        when(matches.existsByCompetitionIdAndPastDatesIsNotNull(9L)).thenReturn(true);
        when(matches.findRegularPhase(9L)).thenReturn(Arrays.asList(first, match(2, "Jornada 1", null),
                match(3, "Jornada 1", KICKOFF.plus(DAY))));

        first.moveByProvider(KICKOFF.plus(HOUR), KICKOFF.plus(MINUTE));

        assertEquals(KICKOFF, SeasonStandingsService.lockAt(edition, matches));
    }

    @Test
    @DisplayName("Solo se apuntan los cambios cercanos, y un partido recién creado no tiene ninguno")
    void onlyNearChangesAreKept() {
        Match far = match(1, "Jornada 30", KICKOFF);
        far.moveByProvider(KICKOFF.plus(DAY), KICKOFF.minus(DAY.multipliedBy(30)));
        assertNull(far.getPastDates());
        Match created = Match.builder().build();
        created.moveByProvider(KICKOFF, KICKOFF);
        assertNull(created.getPastDates());

        Match flapping = match(1, "Jornada 1", KICKOFF);
        for (int i = 1; i <= 100; i++) {
            flapping.moveByProvider(KICKOFF.plus(MINUTE.multipliedBy(i % 2)), KICKOFF.plus(MINUTE.multipliedBy(i + 2)));
        }
        assertTrue(flapping.dateChanges().size() <= 40);
        assertFalse(lock(edition(PredictionLockMode.PER_MATCH, 0), flapping).isAfter(KICKOFF.plus(MINUTE)));
    }
}
