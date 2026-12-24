package app.porrapp.service.tournament;

import app.porrapp.service.prediction.CustomLockService;
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchDateChangeRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OfficialCompetitionLinkServiceTest {
    private final EditionRepository editions = mock(EditionRepository.class);
    private final CompetitionRepository competitions = mock(CompetitionRepository.class);
    private final MatchRepository matches = mock(MatchRepository.class);
    private final PredictionRepository predictions = mock(PredictionRepository.class);
    private final CustomLockService locks = mock(CustomLockService.class);
    private final MatchDateChangeRepository dateChanges = mock(MatchDateChangeRepository.class);
    private final OfficialCompetitionLinkService service = new OfficialCompetitionLinkService(
            editions, competitions, matches, predictions, mock(ScoreInvalidationService.class), locks, dateChanges);

    {
        when(locks.state(any())).thenReturn(state(false, false));
    }

    private static CustomLockService.LockState state(boolean firstTie, boolean fullyLocked) {
        return new CustomLockService.LockState(PredictionLockMode.PER_MATCH, 0, null, List.of(),
                List.of(List.of(firstTie)), firstTie, fullyLocked, null);
    }

    private final League league = League.builder().id(7L)
            .adminUser(UserAccount.builder().googleEmail("admin@test.dev").build()).build();
    private final Competition custom = Competition.builder().id(30L).ownerLeague(league).build();
    private final Competition worlds = Competition.builder().id(19L).externalId("lol.worlds")
            .formatType("TOURNAMENT").build();
    private final Instant start = AppTime.fromLocal(LocalDateTime.of(2026, 11, 3, 23, 0));

    private Match match(long id, Competition competition, String round, String home, String away, int day) {
        return Match.builder().id(id).competition(competition).round(round).matchDate(start.plus(day, ChronoUnit.DAYS))
                .homeTeam(Team.builder().name(home).build()).awayTeam(Team.builder().name(away).build()).build();
    }

    @Test
    void movesLeagueToWorldsAndTranslatesPredictions() {
        // Cuadro personalizado con siglas y otros emparejamientos de semifinales.
        when(matches.findByCompetitionId(30L)).thenReturn(List.of(
                match(1, custom, "bracket-1", "BLG", "DK", 0),
                match(2, custom, "bracket-1", "T1", "KC", 0),
                match(3, custom, "bracket-1", "IG", "TES", 0),
                match(4, custom, "bracket-1", "Gen.G", "LYON", 0)));
        when(matches.findByCompetitionId(19L)).thenReturn(List.of(
                match(767, worlds, "qf", "Invictus Gaming", "TOP ESPORTS", 0),
                match(768, worlds, "qf", "Gen.G Esports", "LYON", 1),
                match(769, worlds, "qf", "Dplus KIA", "BILIBILI GAMING", 2),
                match(770, worlds, "qf", "T1", "Karmine Corp", 3)));
        Edition edition = Edition.builder().id(5L).league(league).competition(custom)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).lockMode(PredictionLockMode.PER_MATCH).build();
        when(editions.findByLeagueIdAndStatus(7L, "ACTIVE")).thenReturn(Optional.of(edition));
        when(editions.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(competitions.findById(19L)).thenReturn(Optional.of(worlds));
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of("BLG", "T1", "IG", "Gen.G"), List.of("T1", "Gen.G"), List.of("Gen.G")));
        data.setChampion("Gen.G");
        Prediction prediction = Prediction.builder().bracketData(data).build();
        when(predictions.findByEditionLeagueId(7L)).thenReturn(List.of(prediction));

        service.link(7L, "admin@test.dev", 19L);

        assertEquals(worlds, edition.getCompetition());
        assertEquals(PredictionLockMode.PER_MATCH, edition.getLockMode());
        assertNull(edition.getLockDate());
        PredictionDataDTO translated = prediction.getBracketData();
        assertEquals(List.of(
                List.of("Invictus Gaming", "Gen.G Esports", "BILIBILI GAMING", "T1"),
                List.of("Gen.G Esports", "T1"),
                List.of("Gen.G Esports")), translated.getCustomRounds());
        assertEquals("Gen.G Esports", translated.getChampion());
        assertNull(translated.getGroups());
    }

    @Test
    void rejectsUnknownTeamsAndNonAdmins() {
        when(matches.findByCompetitionId(30L)).thenReturn(List.of(match(1, custom, "bracket-1", "Foo", "Bar", 0)));
        when(matches.findByCompetitionId(19L)).thenReturn(List.of(match(767, worlds, "qf", "T1", "KC", 0)));
        Edition edition = Edition.builder().league(league).competition(custom)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build();
        when(editions.findByLeagueIdAndStatus(7L, "ACTIVE")).thenReturn(Optional.of(edition));
        when(competitions.findById(19L)).thenReturn(Optional.of(worlds));

        assertThrows(BusinessException.class, () -> service.link(7L, "other@test.dev", 19L));
        assertThrows(BusinessException.class, () -> service.link(7L, "admin@test.dev", 19L));
        assertEquals(custom, edition.getCompetition());
    }

    @Test
    void aFixedDateNeverGoesPastTheFirstOfficialTie() {
        assertEquals(start.plus(2, ChronoUnit.DAYS), linkedLock(start.plus(9, ChronoUnit.DAYS)));
        assertEquals(start.plus(1, ChronoUnit.DAYS), linkedLock(start.plus(1, ChronoUnit.DAYS)));
        assertEquals(start.plus(2, ChronoUnit.DAYS), linkedLock(null));
    }

    /** Cierre que queda al pasar a la oficial (primer cruce, el día 2) una liga con ese cierre en fecha fija. */
    private Instant linkedLock(Instant fixed) {
        when(matches.findByCompetitionId(30L)).thenReturn(List.of(match(1, custom, "bracket-1", "T1", "KC", 0)));
        when(matches.findByCompetitionId(19L)).thenReturn(List.of(match(767, worlds, "qf", "T1", "KC", 2)));
        Edition edition = Edition.builder().id(5L).league(league).competition(custom)
                .poolFormat(PoolFormat.FULL_BRACKET).lockMode(PredictionLockMode.FIXED_DATE).lockDate(fixed).build();
        when(editions.findByLeagueIdAndStatus(7L, "ACTIVE")).thenReturn(Optional.of(edition));
        when(editions.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(competitions.findById(19L)).thenReturn(Optional.of(worlds));
        service.link(7L, "admin@test.dev", 19L);
        return edition.getLockDate();
    }

    @Test
    void groupsSavedAloneDoNotFollowToTheOfficialBracket() {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setGroups(java.util.Map.of("A", List.of("T1", "KC")));
        data.setCustomRounds(List.of());
        Prediction prediction = Prediction.builder().bracketData(data).build();
        when(predictions.findByEditionLeagueId(7L)).thenReturn(List.of(prediction));

        linkedLock(null);

        assertNull(prediction.getBracketData().getGroups());
        assertEquals(List.of(), prediction.getBracketData().getCustomRounds());
    }

    @Test
    void aBracketAlreadySeenDoesNotReopenWithTheOfficialDates() {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of("T1")));
        when(predictions.findByEditionLeagueId(7L)).thenReturn(List.of(Prediction.builder().bracketData(data).build()));
        for (CustomLockService.LockState closed : List.of(state(true, true), state(true, false))) {
            when(locks.state(any())).thenReturn(closed, state(false, false));
            assertThrows(BusinessException.class, () -> linkedLock(null));
        }

        // Cerrado antes y después, o sin cuadros rellenos, sí se pasa.
        when(locks.state(any())).thenReturn(state(true, true));
        linkedLock(null);
        when(predictions.findByEditionLeagueId(7L)).thenReturn(List.of());
        when(locks.state(any())).thenReturn(state(true, true), state(false, false));
        linkedLock(null);
    }

    private static CustomLockService.LockState picks(boolean fullyLocked, List<List<Boolean>> picks) {
        return new CustomLockService.LockState(PredictionLockMode.PER_MATCH, 0, null, List.of(), picks,
                fullyLocked, fullyLocked, null);
    }

    /** Lo que se cierra al pasar un cuadro de T1-KC y BLG-DK a la oficial, que los lleva en el orden contrario. */
    private OfficialCompetitionLinkService.Closing closing(CustomLockService.LockState before,
                                                           CustomLockService.LockState after) {
        when(matches.findByCompetitionId(30L)).thenReturn(List.of(
                match(1, custom, "bracket-1", "T1", "KC", 0), match(2, custom, "bracket-1", "BLG", "DK", 3)));
        when(matches.findByCompetitionId(19L)).thenReturn(List.of(
                match(767, worlds, "sf", "BLG", "DK", 0), match(768, worlds, "sf", "T1", "KC", 3)));
        Edition edition = Edition.builder().id(5L).league(league).competition(custom)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).lockMode(PredictionLockMode.PER_MATCH).build();
        when(editions.findByLeagueIdAndStatus(7L, "ACTIVE")).thenReturn(Optional.of(edition));
        when(competitions.findById(19L)).thenReturn(Optional.of(worlds));
        when(locks.state(any())).thenReturn(before, after);
        return service.closing(7L, "admin@test.dev", 19L);
    }

    @Test
    void saysWhatTheOfficialOneClosesWithoutSavingIt() {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of("T1", "BLG"), List.of("T1")));
        Prediction prediction = Prediction.builder().bracketData(data).build();
        when(predictions.findByEditionLeagueId(7L)).thenReturn(List.of(prediction));
        List<List<Boolean>> open = List.of(List.of(false, false), List.of(false));
        List<List<Boolean>> closed = List.of(List.of(true, true), List.of(true));

        assertEquals(new OfficialCompetitionLinkService.Closing(true, 3), closing(picks(false, open), picks(true, closed)));
        assertEquals(new OfficialCompetitionLinkService.Closing(false, 1),
                closing(picks(false, open), picks(false, List.of(List.of(true, false), List.of(false)))));
        // T1-KC ya estaba cerrado y en la oficial es el segundo: no se cierra nada nuevo.
        assertEquals(new OfficialCompetitionLinkService.Closing(false, 0),
                closing(picks(false, List.of(List.of(true, false), List.of(false))),
                        picks(false, List.of(List.of(false, true), List.of(false)))));
        assertEquals(new OfficialCompetitionLinkService.Closing(false, 0), closing(picks(true, closed), picks(true, closed)));
        assertThrows(BusinessException.class, () -> service.closing(7L, "other@test.dev", 19L));

        assertEquals(List.of(List.of("T1", "BLG"), List.of("T1")), prediction.getBracketData().getCustomRounds());
        verify(editions, never()).save(any());
        verify(predictions, never()).flush();
    }

    /** Pasa a la oficial un cuadro relleno de dos cruces; allí van en el orden contrario. */
    private void linkTwoTies(List<Boolean> closedBefore, List<Boolean> closedAfter) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of("T1", "BLG"), List.of("T1")));
        when(predictions.findByEditionLeagueId(7L)).thenReturn(List.of(Prediction.builder().bracketData(data).build()));
        when(matches.findByCompetitionId(30L)).thenReturn(List.of(
                match(1, custom, "bracket-1", "T1", "KC", 0), match(2, custom, "bracket-1", "BLG", "DK", 3)));
        when(matches.findByCompetitionId(19L)).thenReturn(List.of(
                match(767, worlds, "sf", "BLG", "DK", 0), match(768, worlds, "sf", "T1", "KC", 3)));
        Edition edition = Edition.builder().id(5L).league(league).competition(custom)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).lockMode(PredictionLockMode.PER_MATCH).build();
        when(editions.findByLeagueIdAndStatus(7L, "ACTIVE")).thenReturn(Optional.of(edition));
        when(editions.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(competitions.findById(19L)).thenReturn(Optional.of(worlds));
        when(locks.state(any())).thenReturn(ties(closedBefore), ties(closedAfter));
        service.link(7L, "admin@test.dev", 19L);
    }

    private static CustomLockService.LockState ties(List<Boolean> closed) {
        return new CustomLockService.LockState(PredictionLockMode.PER_MATCH, 0, null, List.of(),
                List.of(closed, List.of(false)), closed.contains(true), false, null);
    }

    @Test
    void theTieAlreadySeenIsTheOneThatMustStayClosed() {
        // T1-KC, cerrado; en la oficial el cerrado es el otro, aunque también haya uno.
        assertThrows(BusinessException.class, () -> linkTwoTies(List.of(true, false), List.of(true, false)));
        linkTwoTies(List.of(true, false), List.of(false, true));
    }

    @Test
    void aTieSeenByMovingItsDateDoesNotComeBackOpen() {
        when(dateChanges.existsByMatchId(1L)).thenReturn(true);
        assertThrows(BusinessException.class, () -> linkTwoTies(List.of(false, false), List.of(true, false)));
        linkTwoTies(List.of(false, false), List.of(false, true));
    }

    @Test
    void aHalfFilledBracketStaysHalfFilled() {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(new java.util.ArrayList<>(List.of(
                java.util.Arrays.asList("T1", null, "IG", null), java.util.Arrays.asList("T1", null),
                java.util.Arrays.asList((String) null))));

        OfficialCompetitionLinkService.translate(data, java.util.Map.of("IG", "Invictus Gaming"), List.of(
                match(1, worlds, "qf", "T1", "KC", 0), match(2, worlds, "qf", "BLG", "DK", 0),
                match(3, worlds, "qf", "TES", "Invictus Gaming", 0), match(4, worlds, "qf", "LYON", "Gen.G", 0)));

        assertEquals(List.of(java.util.Arrays.asList("T1", null, "Invictus Gaming", null),
                java.util.Arrays.asList("T1", null), java.util.Arrays.asList((String) null)), data.getCustomRounds());
        assertNull(data.getChampion());
    }
}
