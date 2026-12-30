package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class MatchdayLockTest {
    private final Instant saturday = AppTime.fromLocal(LocalDateTime.of(2026, 11, 7, 14, 0));
    private final Match first = match(1, "Jornada 12", saturday);
    private final Match late = match(2, "Jornada 12", saturday.plus(7, ChronoUnit.HOURS));
    private final Match sunday = match(3, "Jornada 12", saturday.plus(1, ChronoUnit.DAYS));
    private final Match nextRound = match(4, "Jornada 13", saturday.plus(5, ChronoUnit.HOURS));
    private final List<Match> calendar = List.of(first, late, sunday, nextRound);

    private static Match match(long id, String round, Instant date) {
        return Match.builder().id(id).round(round).matchDate(date).build();
    }

    private static Edition edition(PredictionLockMode mode, int offset) {
        return Edition.builder().poolFormat(PoolFormat.MATCH_DAY).lockMode(mode).lockOffsetMinutes(offset).build();
    }

    @Test
    void legacyLeaguesStillLockEachMatchAtKickOff() {
        Map<Long, Instant> locks = MatchdayLock.lockTimes(edition(PredictionLockMode.FIXED_DATE, 0), calendar, calendar);
        assertEquals(late.getMatchDate(), locks.get(2L));
        assertEquals(PredictionLockMode.PER_MATCH, MatchdayLock.mode(edition(PredictionLockMode.FIXED_DATE, 0)));
    }

    /** Sábado a las 16:30 y a las 21:00 y domingo a las 12:00, en Ciudad de México. */
    private final List<Match> mexico = List.of(match(20, "Jornada 1", Instant.parse("2027-01-09T22:30:00Z")),
            match(21, "Jornada 1", Instant.parse("2027-01-10T03:00:00Z")),
            match(22, "Jornada 1", Instant.parse("2027-01-10T18:00:00Z")));

    @Test
    void theDayIsTheOneOfTheLeague() {
        Edition madrid = edition(PredictionLockMode.PER_DAY, 0);
        Edition league = madrid.toBuilder().timeZone("America/Mexico_City").build();

        Map<Long, Instant> locks = MatchdayLock.lockTimes(league, mexico, mexico);
        assertEquals(mexico.get(0).getMatchDate(), locks.get(21L));
        assertEquals(mexico.get(2).getMatchDate(), locks.get(22L));

        // Una liga de las de siempre: en Madrid el segundo ya es domingo, y cierra con él el tercero.
        Map<Long, Instant> before = MatchdayLock.lockTimes(madrid, mexico, mexico);
        assertEquals(mexico.get(1).getMatchDate(), before.get(21L));
        assertEquals(mexico.get(1).getMatchDate(), before.get(22L));
    }

    @Test
    void theWeekIsTheOneOfTheLeague() {
        // Domingo a las 20:00 en Ciudad de México, lunes de madrugada en Madrid.
        Match sundayNight = match(23, "Jornada 1", Instant.parse("2027-01-11T02:00:00Z"));
        Edition madrid = edition(PredictionLockMode.PER_ROUND, 0).toBuilder().multiCompetition(true).build();
        Edition league = madrid.toBuilder().timeZone("America/Mexico_City").build();

        assertEquals("Semana 2027-01-04", app.porrapp.util.MatchRound.label(league, sundayNight));
        assertEquals("Semana 2027-01-11", app.porrapp.util.MatchRound.label(madrid, sundayNight));
    }

    @Test
    void perMatchSubtractsTheMargin() {
        Map<Long, Instant> locks = MatchdayLock.lockTimes(edition(PredictionLockMode.PER_MATCH, 60), calendar, calendar);
        assertEquals(late.getMatchDate().minus(1, ChronoUnit.HOURS), locks.get(2L));
    }

    @Test
    void perDayLocksEveryMatchOfTheDayWithTheFirstOne() {
        Map<Long, Instant> locks = MatchdayLock.lockTimes(edition(PredictionLockMode.PER_DAY, 1440), calendar, calendar);
        assertEquals(saturday.minus(1, ChronoUnit.DAYS), locks.get(2L));
        assertEquals(saturday.minus(1, ChronoUnit.DAYS), locks.get(4L));
        assertEquals(saturday, locks.get(3L));
    }

    @Test
    void perRoundLocksTheWholeJornadaWithItsFirstMatch() {
        Map<Long, Instant> locks = MatchdayLock.lockTimes(edition(PredictionLockMode.PER_ROUND, 60),
                List.of(sunday, nextRound), calendar);
        assertEquals(saturday.minus(1, ChronoUnit.HOURS), locks.get(3L));
        assertEquals(nextRound.getMatchDate().minus(1, ChronoUnit.HOURS), locks.get(4L));
    }

    private static Edition perRound() {
        return edition(PredictionLockMode.PER_ROUND, 0);
    }

    /** Una jornada de ocho partidos entre el sábado y el domingo, más los que se añadan. */
    private List<Match> round(String name, Match... extra) {
        List<Match> round = new java.util.ArrayList<>(List.of(extra));
        for (int i = 0; i < 8; i++) round.add(match(100 + i, name, saturday.plus(i * 3L, ChronoUnit.HOURS)));
        return round;
    }

    @Test
    void anEarlyMatchLocksAloneAndDoesNotDragItsRound() {
        Match early = match(1, "Jornada 23", saturday.minus(60, ChronoUnit.DAYS));
        Match earlyToo = match(2, "Jornada 23", saturday.minus(59, ChronoUnit.DAYS));
        List<Match> round = round("Jornada 23", early, earlyToo);

        Map<Long, Instant> locks = MatchdayLock.lockTimes(perRound(), round, round);

        assertEquals(early.getMatchDate(), locks.get(1L));
        assertEquals(earlyToo.getMatchDate(), locks.get(2L));
        for (long id = 100; id < 108; id++) assertEquals(saturday, locks.get(id));
        // El margen también vale para el adelantado, y para el resto se cuenta desde su primer partido.
        Map<Long, Instant> withMargin = MatchdayLock.lockTimes(edition(PredictionLockMode.PER_ROUND, 60), round, round);
        assertEquals(early.getMatchDate().minus(1, ChronoUnit.HOURS), withMargin.get(1L));
        assertEquals(saturday.minus(1, ChronoUnit.HOURS), withMargin.get(107L));
    }

    @Test
    void aSeasonLeagueFollowsTheSameRule() {
        Edition season = perRound();
        season.setPoolFormat(PoolFormat.SEASON);
        List<Match> round = round("Jornada 23", match(1, "Jornada 23", saturday.minus(60, ChronoUnit.DAYS)));
        assertEquals(saturday, MatchdayLock.lockTimes(season, round, round).get(107L));
    }

    @Test
    void sevenDaysIsTheLimit() {
        // El grueso se mide en el tercer partido de cada nueve: el sábado 6 horas después del primero.
        Instant bulk = saturday.plus(6, ChronoUnit.HOURS);
        List<Match> atLimit = round("Jornada 23", match(1, "Jornada 23", bulk.minus(7, ChronoUnit.DAYS)));
        assertEquals(bulk.minus(7, ChronoUnit.DAYS), MatchdayLock.lockTimes(perRound(), atLimit, atLimit).get(107L));

        List<Match> beyond = round("Jornada 23",
                match(1, "Jornada 23", bulk.minus(7, ChronoUnit.DAYS).minusSeconds(1)));
        assertEquals(saturday, MatchdayLock.lockTimes(perRound(), beyond, beyond).get(107L));
    }

    @Test
    void postponedMatchesNeitherReopenTheirRoundNorMakeTheRestEarly() {
        // Dos aplazados a dentro de un mes: su jornada sigue cerrándose con el primero, y ellos con ella.
        Match postponed = match(1, "Jornada 12", saturday.plus(30, ChronoUnit.DAYS));
        List<Match> round = round("Jornada 12", postponed, match(2, "Jornada 12", saturday.plus(31, ChronoUnit.DAYS)));
        assertEquals(saturday, MatchdayLock.lockTimes(perRound(), round, round).get(1L));

        // Aplazada media jornada: los jugados no pasan a ser adelantados ni reabren a los demás.
        List<Match> half = new java.util.ArrayList<>();
        for (int i = 0; i < 5; i++) half.add(match(10 + i, "Jornada 12", saturday.plus(i, ChronoUnit.HOURS)));
        for (int i = 0; i < 5; i++) half.add(match(20 + i, "Jornada 12", saturday.plus(40 + i, ChronoUnit.DAYS)));
        assertEquals(saturday, MatchdayLock.lockTimes(perRound(), half, half).get(24L));
    }

    @Test
    void aRoundOfTwoNeverHasAnEarlyMatch() {
        List<Match> two = List.of(match(1, "Jornada 1", saturday), match(2, "Jornada 1", saturday.plus(20, ChronoUnit.DAYS)));
        assertEquals(saturday, MatchdayLock.lockTimes(perRound(), two, two).get(2L));
    }

    @Test
    void twoLeggedKnockoutsStillLockWithTheFirstLeg() {
        List<Match> ties = new java.util.ArrayList<>();
        // Una ida adelantada y las vueltas dos semanas después: toda la ronda se cierra con la primera ida.
        ties.add(match(1, "r16", saturday));
        for (int i = 0; i < 8; i++) ties.add(match(10 + i, "r16", saturday.plus(14 + i, ChronoUnit.DAYS)));
        assertEquals(saturday, MatchdayLock.lockTimes(perRound(), ties, ties).get(17L));
    }

    @Test
    void aRoundClosedBeforeTheRuleExistedStaysClosed() {
        Match early = match(1, "Jornada 23", saturday.minus(60, ChronoUnit.DAYS));
        List<Match> round = round("Jornada 23", early);
        Edition running = perRound();
        // La liga ya existía y el adelantado ya se había jugado: las predicciones de la jornada ya se ven.
        running.setEarlyMatchesSince(early.getMatchDate().plus(1, ChronoUnit.DAYS));
        assertEquals(early.getMatchDate(), MatchdayLock.lockTimes(running, round, round).get(107L));
        // Si el adelantado se juega después, la regla nueva ya vale.
        running.setEarlyMatchesSince(early.getMatchDate().minusSeconds(1));
        assertEquals(saturday, MatchdayLock.lockTimes(running, round, round).get(107L));
    }

    @Test
    void multiCompetitionLeaguesLockTheWholeWeekWithItsFirstMatch() {
        Edition weekly = edition(PredictionLockMode.PER_ROUND, 0);
        weekly.setMultiCompetition(true);
        // Otra competición, otra jornada: en la misma semana se cierra con el primero; el lunes, aparte.
        Match monday = match(5, "Jornada 13", saturday.plus(2, ChronoUnit.DAYS));
        List<Match> league = List.of(first, nextRound, monday);
        Map<Long, Instant> locks = MatchdayLock.lockTimes(weekly, league, league);
        assertEquals(saturday, locks.get(4L));
        assertEquals(monday.getMatchDate(), locks.get(5L));
        assertEquals("Las predicciones de esta semana ya están cerradas",
                MatchdayLock.reason(weekly, nextRound, saturday.plus(1, ChronoUnit.HOURS)));
    }

    @Test
    void nflLeaguesLockByWeeksAndSaySo() {
        Edition nfl = edition(PredictionLockMode.PER_ROUND, 0);
        nfl.setCompetition(app.porrapp.model.Competition.builder().externalId("nfl").build());
        assertEquals("Las predicciones de esta semana ya están cerradas",
                MatchdayLock.reason(nfl, nextRound, saturday.plus(1, ChronoUnit.HOURS)));
        assertEquals("Las predicciones de esta jornada ya están cerradas",
                MatchdayLock.reason(edition(PredictionLockMode.PER_ROUND, 0), nextRound, saturday.plus(1, ChronoUnit.HOURS)));
    }

    private static Edition active() {
        return Edition.builder().poolFormat(PoolFormat.MATCH_DAY).status("ACTIVE").build();
    }

    @Test
    void anOpenMatchWithFutureDeadlineIsOpen() {
        Instant now = saturday.minus(1, ChronoUnit.HOURS);
        assertEquals(MatchdayLock.Closure.OPEN, MatchdayLock.closure(active(), first, saturday, now));
        assertEquals(MatchdayLock.Closure.OPEN, MatchdayLock.closure(active(), first, null, now));
        assertFalse(MatchdayLock.closure(null, first, saturday, now).isClosed());
    }

    @Test
    void theSameClosureRuleAppliesToListSaveSurvivorAndReveal() {
        Instant now = saturday;
        assertEquals(MatchdayLock.Closure.DEADLINE, MatchdayLock.closure(active(), first, saturday, now));
        assertTrue(MatchdayLock.closure(active(), first, saturday, now).isClosed());

        first.setFinished(true);
        assertEquals(MatchdayLock.Closure.FINISHED, MatchdayLock.closure(active(), first, null, now.minus(1, ChronoUnit.DAYS)));

        Match cancelled = match(9, "Jornada 12", saturday);
        cancelled.setStatus(app.porrapp.model.MatchStatusNormalized.CANCELLED);
        assertEquals(MatchdayLock.Closure.STATUS, MatchdayLock.closure(active(), cancelled, null, now.minus(1, ChronoUnit.DAYS)));

        Match postponed = match(10, "Jornada 12", saturday);
        postponed.setStatus(app.porrapp.model.MatchStatusNormalized.POSTPONED);
        assertEquals(MatchdayLock.Closure.OPEN, MatchdayLock.closure(active(), postponed, saturday, now.minus(1, ChronoUnit.DAYS)));
    }

    @Test
    void aClosedEditionClosesEveryMatchEvenWithoutDeadline() {
        Edition closed = Edition.builder().poolFormat(PoolFormat.MATCH_DAY).status("CLOSED").build();
        assertEquals(MatchdayLock.Closure.EDITION_LOCKED,
                MatchdayLock.closure(closed, nextRound, null, saturday.minus(30, ChronoUnit.DAYS)));
    }
}
