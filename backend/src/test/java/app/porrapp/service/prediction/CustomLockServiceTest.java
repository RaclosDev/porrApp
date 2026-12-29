package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class CustomLockServiceTest {
    private static final Instant NOW = AppTime.fromLocal(LocalDateTime.of(2026, 11, 5, 18, 0));

    private final MatchRepository matches = mock(MatchRepository.class);
    private final TeamRepository teams = mock(TeamRepository.class);
    private final EditionRepository editions = mock(EditionRepository.class);
    private final CompetitionTeamRepository competitionTeams = mock(CompetitionTeamRepository.class);
    private final CustomLockService service = new CustomLockService(matches, teams, competitionTeams, editions);
    private final Competition competition = Competition.builder().name("Copa").ownerLeague(new League()).build();
    private final List<Match> fixtures = new ArrayList<>();
    private long nextId = 1;

    @BeforeEach
    void setup() {
        competition.setId(9L);
        service.setClock(Clock.fixed(NOW.atZone(CustomLockService.ZONE).toInstant(), CustomLockService.ZONE));
        when(matches.findByCompetitionId(9L)).thenReturn(fixtures);
    }

    private Edition edition(PredictionLockMode mode, int offset) {
        return Edition.builder().competition(competition).poolFormat(PoolFormat.FULL_BRACKET)
                .lockMode(mode).lockOffsetMinutes(offset).build();
    }

    private Match match(String round, String group, String home, String away, Instant date) {
        Match match = Match.builder().id(nextId++).competition(competition).round(round).groupName(group)
                .homeTeam(Team.builder().name(home).build())
                .awayTeam(away == null ? null : Team.builder().name(away).build())
                .matchDate(date).finished(false).status(MatchStatusNormalized.SCHEDULED).build();
        fixtures.add(match);
        return match;
    }

    @Test
    void perMatchLocksEachWinnerWhenItsMatchStarts() {
        match("bracket-1", null, "A", "B", NOW.minus(1, ChronoUnit.HOURS));
        match("bracket-1", null, "C", "D", NOW.plus(1, ChronoUnit.DAYS));

        var state = service.state(edition(PredictionLockMode.PER_MATCH, 0));

        assertEquals(List.of(List.of(true, false), List.of(false)), state.picks());
        assertTrue(state.anyLocked());
        assertFalse(state.fullyLocked());
        assertEquals(NOW.plus(1, ChronoUnit.DAYS), state.nextLockAt());
    }

    @Test
    void removingAnEarlierFixtureShiftsTheLockedPickIndex() {
        Match future = match("bracket-2", null, "A", "C", NOW.plus(1, ChronoUnit.DAYS));
        match("bracket-2", null, "B", "D", NOW.minus(1, ChronoUnit.HOURS));
        for (int index = 0; index < 4; index++) {
            match("bracket-1", null, "H" + index, "A" + index, NOW.plus(1, ChronoUnit.DAYS));
        }
        Edition edition = edition(PredictionLockMode.PER_MATCH, 0);

        assertEquals(List.of(false, true), service.state(edition).picks().get(1));
        assertEquals(List.of(true, false), service.stateWithoutMatch(edition, future.getId()).picks().get(1));
    }

    @Test
    void perMatchLocksTheRightTieWhenTheNextRoundWasCreatedInAnotherOrder() {
        for (int index = 0; index < 4; index++) {
            match("bracket-1", null, "H" + index, "A" + index, NOW.minus(2, ChronoUnit.DAYS));
        }
        match("bracket-2", null, "H2", "A3", NOW.minus(1, ChronoUnit.HOURS));
        match("bracket-2", null, "H0", "H1", NOW.plus(1, ChronoUnit.DAYS));

        assertEquals(List.of(false, true), service.state(edition(PredictionLockMode.PER_MATCH, 0)).picks().get(1));
    }

    @Test
    void perRoundLocksTheWholeRoundAndGroupsWithTheMargin() {
        match("group", "A", "A", "B", NOW.plus(90, ChronoUnit.MINUTES));
        match("group", "B", "C", "D", NOW.plus(3, ChronoUnit.DAYS));
        match("bracket-1", null, "A", "C", NOW.plus(30, ChronoUnit.MINUTES));
        match("bracket-1", null, "B", "D", NOW.plus(2, ChronoUnit.DAYS));

        var state = service.state(edition(PredictionLockMode.PER_ROUND, 120));

        assertEquals(List.of("A"), state.groups());
        assertEquals(List.of(true, true), state.picks().get(0));
        assertFalse(state.pickLocked(1, 0));
        assertEquals(NOW.plus(3, ChronoUnit.DAYS).minus(120, ChronoUnit.MINUTES), state.nextLockAt());
    }

    @Test
    void byesNeverBlockTheFullLock() {
        match("bracket-1", null, "A", "B", NOW.minus(3, ChronoUnit.DAYS));
        match("bracket-1", null, "C", "D", NOW.minus(3, ChronoUnit.DAYS));
        match("bracket-1", null, "E", null, null);
        match("bracket-2", null, "A", "C", NOW.minus(2, ChronoUnit.DAYS));
        match("bracket-3", null, "A", "E", NOW.minus(1, ChronoUnit.DAYS));

        var state = service.state(edition(PredictionLockMode.PER_MATCH, 0));

        assertFalse(state.pickLocked(0, 2));
        assertFalse(state.pickLocked(1, 1));
        assertTrue(state.fullyLocked());
        assertNull(state.nextLockAt());
    }

    @Test
    void aGroupWithoutFixturesRemainsOpenAfterTheBracketCloses() {
        when(teams.findByCompetitionIdOrderByNameAsc(9L)).thenReturn(List.of(
                Team.builder().id(1L).name("A").build(),
                Team.builder().id(2L).name("B").build()));
        when(competitionTeams.groupByTeamId(9L)).thenReturn(Map.of(1L, "A", 2L, "A"));
        match("bracket-1", null, "A", "B", NOW.minus(1, ChronoUnit.DAYS));

        var state = service.state(edition(PredictionLockMode.PER_MATCH, 0));

        assertTrue(state.anyLocked());
        assertFalse(state.fullyLocked());
        assertFalse(state.groupLocked("A"));
    }

    @Test
    void aLoneByeDoesNotCloseTheBracket() {
        match("bracket-1", null, "A", null, null);
        for (PredictionLockMode mode : List.of(PredictionLockMode.PER_ROUND, PredictionLockMode.PER_MATCH)) {
            var state = service.state(edition(mode, 0));

            assertFalse(state.fullyLocked());
            assertFalse(state.anyLocked());
        }
    }

    @Test
    void aFinishedOrLiveMatchLocksEvenWithoutADate() {
        match("bracket-1", null, "A", "B", null).setStatus(MatchStatusNormalized.LIVE);
        match("bracket-1", null, "C", "D", null).setFinished(true);

        var state = service.state(edition(PredictionLockMode.PER_MATCH, 0));

        assertEquals(List.of(true, true), state.picks().get(0));
    }

    @Test
    void fixedDateLocksEverythingAtOnce() {
        match("group", "A", "A", "B", NOW.plus(1, ChronoUnit.DAYS));
        match("bracket-1", null, "A", "B", NOW.plus(2, ChronoUnit.DAYS));
        Edition edition = edition(PredictionLockMode.FIXED_DATE, 0);
        edition.setLockDate(NOW.minus(1, ChronoUnit.MINUTES));

        var state = service.state(edition);

        assertTrue(state.fullyLocked());
        assertEquals(List.of("A"), state.groups());
    }

    @Test
    void firstMatchLockIgnoresByesAndAppliesTheMargin() {
        match("bracket-1", null, "E", null, NOW.plus(1, ChronoUnit.HOURS));
        match("bracket-1", null, "A", "B", NOW.plus(2, ChronoUnit.DAYS));
        assertEquals(NOW.plus(2, ChronoUnit.DAYS).minus(1, ChronoUnit.DAYS), service.firstMatchLock(edition(PredictionLockMode.FIRST_MATCH, 24 * 60)));
    }

    @Test
    void lockedPartsCannotChangeButOpenOnesCan() {
        match("bracket-1", null, "A", "B", NOW.minus(1, ChronoUnit.HOURS));
        match("bracket-1", null, "C", "D", NOW.plus(1, ChronoUnit.DAYS));
        var state = service.state(edition(PredictionLockMode.PER_MATCH, 0));
        PredictionDataDTO saved = bracket(List.of(List.of("A", "C"), List.of("A")), "A");

        assertDoesNotThrow(() -> service.requireLockedPartsUnchanged(state, saved,
                bracket(List.of(List.of("A", "D"), List.of("D")), "D")));
        assertThrows(BusinessException.class, () -> service.requireLockedPartsUnchanged(state, saved,
                bracket(List.of(List.of("B", "C"), List.of("B")), "B")));
    }

    @Test
    void lateEntrantsCannotPickTiesThatAreAlreadyLocked() {
        match("bracket-1", null, "A", "B", NOW.minus(1, ChronoUnit.HOURS));
        match("bracket-1", null, "C", "D", NOW.plus(1, ChronoUnit.DAYS));
        var state = service.state(edition(PredictionLockMode.PER_MATCH, 0));

        assertThrows(BusinessException.class, () -> service.requireLockedPartsUnchanged(state, null,
                bracket(List.of(List.of("A", "C"), List.of("C")), "C")));
        assertDoesNotThrow(() -> service.requireLockedPartsUnchanged(state, null,
                bracket(List.of(java.util.Arrays.asList(null, "C"), List.of("C")), "C")));
    }

    @Test
    void othersOnlySeeWhatIsAlreadyLocked() {
        match("group", "A", "A", "B", NOW.minus(2, ChronoUnit.HOURS));
        match("group", "B", "C", "D", NOW.plus(1, ChronoUnit.DAYS));
        match("bracket-1", null, "A", "C", NOW.minus(1, ChronoUnit.HOURS));
        match("bracket-1", null, "B", "D", NOW.plus(2, ChronoUnit.DAYS));
        var state = service.state(edition(PredictionLockMode.PER_MATCH, 0));
        PredictionDataDTO data = bracket(List.of(List.of("A", "D"), List.of("A")), "A");
        data.setGroups(Map.of("A", List.of("A", "B"), "B", List.of("D", "C")));

        PredictionDataDTO visible = service.lockedPartsOnly(state, data);

        assertEquals(Map.of("A", List.of("A", "B")), visible.getGroups());
        assertEquals(java.util.Arrays.asList("A", null), visible.getCustomRounds().get(0));
        assertNull(visible.getChampion());
        assertEquals(List.of(List.of("A", "D"), List.of("A")), data.getCustomRounds());
    }

    @Test
    void byesAreShownButNeverAnOpenChoiceThatPassesThrough() {
        match("bracket-1", null, "A", null, null);
        match("bracket-1", null, "B", "C", NOW.minus(1, ChronoUnit.HOURS));
        match("bracket-1", null, "D", "E", NOW.plus(1, ChronoUnit.DAYS));
        var state = service.state(edition(PredictionLockMode.PER_MATCH, 0));
        PredictionDataDTO data = bracket(List.of(List.of("A", "B", "D"), List.of("A", "D"), List.of("D")), "D");

        // El tercer cruce sigue abierto: ni él ni el pase directo que sale de él dicen a quién eligió.
        PredictionDataDTO visible = service.lockedPartsOnly(state, data);
        assertEquals(java.util.Arrays.asList("A", "B", null), visible.getCustomRounds().get(0));
        assertEquals(java.util.Arrays.asList(null, null), visible.getCustomRounds().get(1));

        service.setClock(java.time.Clock.fixed(NOW.plus(2, ChronoUnit.DAYS), CustomLockService.ZONE));
        PredictionDataDTO later = service.lockedPartsOnly(service.state(edition(PredictionLockMode.PER_MATCH, 0)), data);
        assertEquals(List.of("A", "B", "D"), later.getCustomRounds().get(0));
        assertEquals(java.util.Arrays.asList(null, "D"), later.getCustomRounds().get(1));
        assertNull(later.getChampion());
    }

    @Test
    void seasonStandingsLockWithTheFirstRegularMatch() {
        Edition season = season();
        when(matches.findFirstRegularPhaseDate(9L)).thenReturn(NOW.plus(1, ChronoUnit.HOURS));

        var open = service.state(season);

        assertFalse(open.standingsLocked());
        assertFalse(open.fullyLocked());
        assertEquals(NOW.plus(1, ChronoUnit.HOURS).minus(10, ChronoUnit.MINUTES), open.standingsLockAt());
        assertEquals(open.standingsLockAt(), open.nextLockAt());

        when(matches.findFirstRegularPhaseDate(9L)).thenReturn(NOW.plus(5, ChronoUnit.MINUTES));
        var closed = service.state(season);

        assertTrue(closed.standingsLocked());
        assertTrue(closed.anyLocked());
        assertTrue(closed.fullyLocked(), "sin eliminatorias, las jornadas se cierran partido a partido");
        assertNull(closed.nextLockAt());
    }

    @Test
    void seasonStandingsCannotChangeOnceLockedAndStayHiddenUntilThen() {
        Edition season = season();
        PredictionDataDTO saved = standings(Map.of("", Map.of("direct", List.of(1L, 2L))));
        PredictionDataDTO changed = standings(Map.of("", Map.of("direct", List.of(1L, 3L))));
        when(matches.findFirstRegularPhaseDate(9L)).thenReturn(NOW.plus(1, ChronoUnit.DAYS));
        var open = service.state(season);

        assertDoesNotThrow(() -> service.requireLockedPartsUnchanged(open, saved, changed));
        assertNull(service.lockedPartsOnly(open, saved).getStandings());

        when(matches.findFirstRegularPhaseDate(9L)).thenReturn(NOW.minus(1, ChronoUnit.DAYS));
        var closed = service.state(season);

        assertThrows(BusinessException.class, () -> service.requireLockedPartsUnchanged(closed, saved, changed));
        assertThrows(BusinessException.class, () -> service.requireLockedPartsUnchanged(closed, null, saved),
                "quien entra tarde no puede predecir zonas ya cerradas");
        assertDoesNotThrow(() -> service.requireLockedPartsUnchanged(closed, saved,
                standings(Map.of("", Map.of("direct", List.of(1L, 2L), "playoff", List.of())))));
        assertEquals(saved.getStandings(), service.lockedPartsOnly(closed, saved).getStandings());
    }

    private Edition season() {
        Competition champions = Competition.builder().id(9L).externalId("uefa.champions").season("2026/27").build();
        return Edition.builder().competition(champions).poolFormat(PoolFormat.SEASON)
                .seasonPhases(java.util.EnumSet.of(app.porrapp.model.SeasonPhase.STANDINGS,
                        app.porrapp.model.SeasonPhase.MATCHDAYS))
                .lockMode(PredictionLockMode.PER_MATCH).lockOffsetMinutes(10).build();
    }

    private static PredictionDataDTO standings(Map<String, Map<String, List<Long>>> standings) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setStandings(standings);
        return data;
    }

    private static PredictionDataDTO bracket(List<List<String>> rounds, String champion) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(rounds);
        data.setChampion(champion);
        return data;
    }

    @Test
    void officialBracketPlacesLaterMatchesNextToTheirFirstRoundMatches() {
        Competition worlds = Competition.builder().id(19L).externalId("lol.worlds").formatType("TOURNAMENT").build();
        List<Match> official = new ArrayList<>();
        String[][] pairs = {{"IG", "TES"}, {"GEN", "LYON"}, {"DK", "BLG"}, {"T1", "KC"}};
        for (int index = 0; index < 4; index++) {
            official.add(Match.builder().id(100L + index).competition(worlds).round("qf")
                    .homeTeam(Team.builder().name(pairs[index][0]).build())
                    .awayTeam(Team.builder().name(pairs[index][1]).build())
                    .matchDate(NOW.minus(4 - index, ChronoUnit.DAYS)).finished(true).status(MatchStatusNormalized.FINISHED).build());
        }
        // La segunda semifinal (DK - T1) empieza antes que la primera.
        official.add(Match.builder().id(200L).competition(worlds).round("sf")
                .homeTeam(Team.builder().name("DK").build()).awayTeam(Team.builder().name("T1").build())
                .matchDate(NOW.minus(1, ChronoUnit.HOURS)).finished(false).status(MatchStatusNormalized.SCHEDULED).build());
        official.add(Match.builder().id(201L).competition(worlds).round("sf")
                .homeTeam(Team.builder().name("IG").build()).awayTeam(Team.builder().name("GEN").build())
                .matchDate(NOW.plus(1, ChronoUnit.DAYS)).finished(false).status(MatchStatusNormalized.SCHEDULED).build());
        // Fase suiza: no se pronostica y no debe contar como grupo.
        official.add(Match.builder().id(300L).competition(worlds).round("group").groupName("Swiss")
                .homeTeam(Team.builder().name("A").build()).awayTeam(Team.builder().name("B").build())
                .matchDate(NOW.minus(10, ChronoUnit.DAYS)).finished(true).build());
        when(matches.findByCompetitionId(19L)).thenReturn(official);
        Edition edition = Edition.builder().competition(worlds).poolFormat(PoolFormat.KNOCKOUTS_ONLY)
                .lockMode(PredictionLockMode.PER_MATCH).build();

        var state = service.state(edition);

        assertEquals(List.of(List.of(true, true, true, true), List.of(false, true), List.of(false)), state.picks());
        assertEquals(List.of(), state.groups());
        assertEquals(NOW.plus(1, ChronoUnit.DAYS), state.nextLockAt());
    }

    @Test
    void refreshMovesOnlyFutureFirstMatchLocksOfOfficialLeagues() {
        Competition worlds = Competition.builder().id(19L).externalId("lol.worlds").formatType("TOURNAMENT").build();
        when(matches.findByCompetitionId(19L)).thenReturn(List.of(
                Match.builder().id(1L).competition(worlds).round("group").matchDate(NOW.plus(1, ChronoUnit.HOURS))
                        .homeTeam(Team.builder().name("A").build()).awayTeam(Team.builder().name("B").build()).build(),
                Match.builder().id(2L).competition(worlds).round("qf").matchDate(NOW.plus(2, ChronoUnit.DAYS))
                        .homeTeam(Team.builder().name("T1").build()).awayTeam(Team.builder().name("KC").build()).build()));
        Edition open = Edition.builder().competition(worlds).poolFormat(PoolFormat.KNOCKOUTS_ONLY)
                .lockMode(PredictionLockMode.FIRST_MATCH).lockOffsetMinutes(30).lockDate(NOW.plus(5, ChronoUnit.DAYS)).build();
        Edition closed = Edition.builder().competition(worlds).poolFormat(PoolFormat.KNOCKOUTS_ONLY)
                .lockMode(PredictionLockMode.FIRST_MATCH).lockDate(NOW.minus(1, ChronoUnit.HOURS)).build();
        Edition fixed = Edition.builder().competition(worlds).poolFormat(PoolFormat.KNOCKOUTS_ONLY)
                .lockMode(PredictionLockMode.FIXED_DATE).lockDate(NOW.plus(5, ChronoUnit.DAYS)).build();
        when(editions.findByCompetitionIdAndStatus(19L, "ACTIVE")).thenReturn(List.of(open, closed, fixed));

        service.refreshFirstMatchLocks(19L);

        assertEquals(NOW.plus(2, ChronoUnit.DAYS).minus(30, ChronoUnit.MINUTES), open.getLockDate());
        assertEquals(NOW.minus(1, ChronoUnit.HOURS), closed.getLockDate());
        // Una fecha fija posterior al primer cruce dejaría predecir con él jugado: baja hasta él. Si es anterior, manda.
        assertEquals(NOW.plus(2, ChronoUnit.DAYS), fixed.getLockDate());
        fixed.setLockDate(NOW.plus(1, ChronoUnit.DAYS));
        service.refreshFirstMatchLocks(19L);
        assertEquals(NOW.plus(1, ChronoUnit.DAYS), fixed.getLockDate());
    }

    /** Cruces 0..n-1 de la primera ronda, ya jugados: H0-A0, H1-A1… */
    private void firstRound(int count) {
        for (int index = 0; index < count; index++) {
            match("bracket-1", null, "H" + index, "A" + index, NOW.minus(9, ChronoUnit.DAYS));
        }
    }

    private List<Boolean> picksWith(int count, int round, String home, String away) {
        fixtures.clear();
        firstRound(count);
        match("bracket-" + (round + 1), null, home, away, NOW.minus(1, ChronoUnit.HOURS));
        return service.state(edition(PredictionLockMode.PER_MATCH, 0)).picks().get(round);
    }

    @Test
    void aTieOutsideTheBracketNeverLandsOnTheByeWhicheverTeamIsHome() {
        // Con 3 cruces, el hueco 1 de la segunda ronda es el descanso del tercero.
        assertEquals(List.of(true, false), picksWith(3, 1, "H0", "H2"));
        assertEquals(List.of(true, false), picksWith(3, 1, "H2", "H0"));
        assertEquals(List.of(true), picksWith(3, 2, "H2", "H0"));
        // Con 5, el descanso es el hueco 2 en la segunda ronda y el 1 en la tercera.
        assertEquals(List.of(true, false, false), picksWith(5, 1, "H4", "H0"));
        assertEquals(List.of(false, true, false), picksWith(5, 1, "H2", "H4"));
        assertEquals(List.of(true, false), picksWith(5, 2, "H4", "H3"));
        assertEquals(List.of(true, false), picksWith(5, 2, "H0", "H4"));
        assertEquals(List.of(true), picksWith(5, 3, "H4", "H1"));
    }

    @Test
    void aStartedTieOutsideTheBracketLocksThePicksOfBothTeams() {
        // Si solo cerrara uno, en el otro aún se podría elegir a quien ya está jugando.
        assertEquals(List.of(true, true), picksWith(4, 1, "H0", "H2"));
        assertEquals(List.of(true, true), picksWith(4, 1, "H2", "H0"));
    }

    @Test
    void aByeCreatedFirstDoesNotTakeThePlaceOfTheTie() {
        firstRound(3);
        match("bracket-2", null, "H1", null, null);
        match("bracket-2", null, "H2", "H0", NOW.minus(1, ChronoUnit.HOURS));

        assertEquals(List.of(true, false), service.state(edition(PredictionLockMode.PER_MATCH, 0)).picks().get(1));
    }

    @Test
    void aGroupAlreadySeenStaysClosedWhenTheMatchThatClosedItIsPostponed() {
        for (PredictionLockMode mode : List.of(PredictionLockMode.PER_MATCH, PredictionLockMode.PER_ROUND)) {
            fixtures.clear();
            Match first = match("group", "A", "A", "B", NOW.minus(2, ChronoUnit.HOURS));
            match("group", "A", "C", "D", NOW.plus(1, ChronoUnit.DAYS));
            match("group", "B", "E", "F", NOW.plus(2, ChronoUnit.DAYS));
            Edition edition = edition(mode, 0);
            edition.setCreatedAt(NOW.minus(30, ChronoUnit.DAYS));
            assertEquals(List.of("A"), service.state(edition).groups());

            first.moveByProvider(NOW.plus(3, ChronoUnit.DAYS), NOW.minus(1, ChronoUnit.HOURS));
            assertEquals(List.of("A"), service.state(edition).groups());
            assertEquals(NOW.plus(2, ChronoUnit.DAYS), service.state(edition).nextLockAt());

            // Movido antes de cerrarse no se había visto: el grupo sigue abierto.
            fixtures.clear();
            match("group", "A", "A", "B", NOW.plus(2, ChronoUnit.HOURS))
                    .moveByProvider(NOW.plus(3, ChronoUnit.DAYS), NOW.minus(1, ChronoUnit.HOURS));
            match("group", "A", "C", "D", NOW.plus(1, ChronoUnit.DAYS));
            assertEquals(List.of(), service.state(edition).groups());
        }
    }

    @Test
    void withAFixedDateAGroupAlreadyStartedIsLocked() {
        match("group", "A", "A", "B", NOW.minus(1, ChronoUnit.HOURS));
        match("group", "B", "C", "D", NOW.plus(1, ChronoUnit.HOURS));
        Edition edition = edition(PredictionLockMode.FIXED_DATE, 0);
        edition.setLockDate(NOW.plus(3, ChronoUnit.DAYS));

        var state = service.state(edition);

        assertEquals(List.of("A"), state.groups());
        assertFalse(state.anyLocked(), "hasta la fecha fija se puede entrar");
        assertFalse(state.fullyLocked());
        match("bracket-1", null, "A", "C", NOW.plus(1, ChronoUnit.DAYS));
        assertEquals(NOW.plus(1, ChronoUnit.HOURS), service.state(edition).nextLockAt());
        match("bracket-1", null, "B", "D", NOW.minus(1, ChronoUnit.MINUTES));
        assertTrue(service.state(edition).fullyLocked(), "empezado el primer cruce ya no hay nada que predecir");
    }

    @Test
    void aMatchCancelledBeforeItsHourDoesNotCloseItsGroupOrRound() {
        for (PredictionLockMode mode : List.of(PredictionLockMode.PER_MATCH, PredictionLockMode.PER_ROUND)) {
            fixtures.clear();
            Match group = match("group", "A", "A", "B", NOW.plus(2, ChronoUnit.HOURS));
            match("group", "A", "C", "D", NOW.plus(1, ChronoUnit.DAYS));
            Match tie = match("bracket-1", null, "A", "C", NOW.plus(3, ChronoUnit.HOURS));
            match("bracket-1", null, "B", "D", NOW.plus(2, ChronoUnit.DAYS));
            for (Match cancelled : List.of(group, tie)) {
                cancelled.cancelledByProvider(NOW);
                cancelled.setStatus(MatchStatusNormalized.CANCELLED);
            }

            var state = service.state(edition(mode, 0));
            assertEquals(List.of(), state.groups());
            assertEquals(List.of(false, false), state.picks().get(0));
            // El cierre sigue siendo el anunciado: llega con su hora, aunque no se juegue.
            assertEquals(NOW.plus(2, ChronoUnit.HOURS), state.nextLockAt());
            group.setMatchDate(NOW);
            assertEquals(List.of("A"), service.state(edition(mode, 0)).groups());
        }
    }

    @Test
    void whatWasAlreadySeenStaysClosedWhenItsMatchIsCancelled() {
        Edition edition = edition(PredictionLockMode.PER_MATCH, 0);
        edition.setCreatedAt(NOW.minus(30, ChronoUnit.DAYS));
        Match early = match("group", "A", "A", "B", NOW.plus(5, ChronoUnit.MINUTES));
        early.setStatus(MatchStatusNormalized.LIVE);
        Match moved = match("group", "B", "C", "D", NOW.minus(1, ChronoUnit.HOURS));
        match("group", "C", "E", "F", NOW.minus(1, ChronoUnit.HOURS)).setStatus(MatchStatusNormalized.CANCELLED);
        Match walkover = match("group", "D", "G", "H", NOW.plus(1, ChronoUnit.DAYS));
        walkover.setWinnerTeam(walkover.getHomeTeam());
        walkover.setStatus(MatchStatusNormalized.CANCELLED);
        List<String> closed = List.of("A", "B", "C", "D");
        assertEquals(closed, service.state(edition).groups());

        // Empezó antes de su hora y se cancela; y uno ya empezado, al que además le cambian la fecha.
        early.cancelledByProvider(NOW);
        early.setStatus(MatchStatusNormalized.CANCELLED);
        moved.moveByProvider(NOW.plus(9, ChronoUnit.DAYS), NOW);
        moved.setStatus(MatchStatusNormalized.CANCELLED);
        assertEquals(closed, service.state(edition).groups());

        early.setStatus(MatchStatusNormalized.SCHEDULED);
        assertTrue(service.state(edition).groupLocked("A"), "aunque se recupere a su hora");
    }
}
