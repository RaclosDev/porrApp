package app.porrapp.service.prediction;

import app.porrapp.exception.BusinessException;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.dto.PredictionResponseDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.Prediction;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class PredictionServiceTest {

    @Mock
    private PredictionRepository predictionRepository;@Mock
    private UserAccountRepository userAccountRepository;

    @Mock
    private EditionRepository editionRepository;@Mock
    private MembershipRepository membershipRepository;

    @org.mockito.Spy
    private BracketPredictionValidator bracketValidator = new BracketPredictionValidator(mock(app.porrapp.repository.CompetitionTeamRepository.class));

    @Mock
    private CustomBracketPredictionValidator customBracketValidator;

    @Mock
    private CustomLockService customLockService;

    @Mock
    private app.porrapp.service.league.ScorerPickService scorerPickService;

    @Mock
    private SeasonStandingsService seasonStandingsService;

    @Mock
    private ScoreInvalidationService scoreInvalidationService;

    @Mock
    private ReopeningGuard reopeningGuard;

    @Mock
    private app.porrapp.repository.LeagueRepository leagueRepository;

    @InjectMocks
    private PredictionService predictionService;

    private UserAccount owner;
    private UserAccount groupAdmin;
    private UserAccount stranger;
    private League group;
    private Edition edition;
    private Prediction prediction;

    private Edition customEdition(app.porrapp.model.PredictionLockMode mode) {
        app.porrapp.model.Competition competition = app.porrapp.model.Competition.builder()
                .name("Copa").ownerLeague(group).build();
        competition.setId(9L);
        return Edition.builder().league(group).competition(competition)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY).lockMode(mode).build();
    }

    private static CustomLockService.LockState lockState(boolean anyLocked) {
        return new CustomLockService.LockState(app.porrapp.model.PredictionLockMode.PER_MATCH, 0, null,
                List.of(), List.of(List.of(anyLocked, false)), anyLocked, false, null);
    }

    @Test
    void progressiveLockRejectsNewPredictionsOnceSomethingHasStarted() {
        Edition custom = customEdition(app.porrapp.model.PredictionLockMode.PER_MATCH);
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(editionRepository.findByLeagueIdAndStatus(100L, "ACTIVE")).thenReturn(Optional.of(custom));
        when(membershipRepository.existsById(any())).thenReturn(true);
        when(predictionRepository.findByUserGoogleEmailAndEditionLeagueId("owner@test.com", 100L)).thenReturn(Optional.empty());
        when(customLockService.state(custom, java.util.Set.of())).thenReturn(lockState(true));

        BusinessException error = assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("owner@test.com", "Tarde", new PredictionDataDTO(), 100L));
        assertTrue(error.getMessage().contains("ya ha empezado"));
        verify(predictionRepository, never()).save(any());
    }

    private Edition seasonEdition(app.porrapp.model.SeasonPhase... phases) {
        return Edition.builder().league(group).poolFormat(app.porrapp.model.PoolFormat.SEASON)
                .competition(app.porrapp.model.Competition.builder().id(20L).externalId("uefa.champions")
                        .season("2026/27").build())
                .seasonPhases(java.util.EnumSet.copyOf(List.of(phases))).build();
    }

    private void stubSeasonSave(Edition season) {
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(editionRepository.findByLeagueIdAndStatus(100L, "ACTIVE")).thenReturn(Optional.of(season));
        when(membershipRepository.existsById(any())).thenReturn(true);
    }

    @Test
    @DisplayName("Temporada completa: se entra tarde con las zonas ya cerradas, que se validan y llegan vacías")
    void seasonAcceptsLateEntrantsAndValidatesStandings() {
        Edition season = seasonEdition(app.porrapp.model.SeasonPhase.STANDINGS, app.porrapp.model.SeasonPhase.MATCHDAYS);
        stubSeasonSave(season);
        when(predictionRepository.findByUserGoogleEmailAndEditionLeagueId("owner@test.com", 100L)).thenReturn(Optional.empty());
        when(customLockService.state(season, java.util.Set.of())).thenReturn(lockState(true));
        when(predictionRepository.save(any())).thenAnswer(call -> call.getArgument(0));
        PredictionDataDTO data = new PredictionDataDTO();
        data.setStandings(java.util.Map.of("", java.util.Map.of("direct", List.of(1L, 2L))));

        predictionService.createPrediction("owner@test.com", "Mía", data, 100L);

        verify(seasonStandingsService).validate(season, data.getStandings());
        verify(customLockService).requireLockedPartsUnchanged(any(), isNull(), eq(data));
        verify(predictionRepository).save(any());
    }

    @Test
    @DisplayName("Temporada completa: al guardar solo los cruces se conservan las zonas, y al revés")
    void seasonKeepsThePartThatIsNotSent() {
        Edition season = seasonEdition(app.porrapp.model.SeasonPhase.STANDINGS, app.porrapp.model.SeasonPhase.KNOCKOUTS);
        stubSeasonSave(season);
        PredictionDataDTO saved = new PredictionDataDTO();
        saved.setStandings(java.util.Map.of("", java.util.Map.of("direct", List.of(1L))));
        saved.setCustomRounds(List.of(List.of("Real Madrid")));
        prediction.setEdition(season);
        prediction.setBracketData(saved);
        when(predictionRepository.findByUserGoogleEmailAndEditionLeagueId("owner@test.com", 100L))
                .thenReturn(Optional.of(prediction));
        when(customLockService.state(season, java.util.Set.of())).thenReturn(lockState(false));
        when(predictionRepository.save(any())).thenAnswer(call -> call.getArgument(0));

        PredictionDataDTO zones = new PredictionDataDTO();
        zones.setStandings(java.util.Map.of("", java.util.Map.of("direct", List.of(2L))));
        Prediction afterZones = predictionService.createPrediction("owner@test.com", null, zones, 100L);
        assertEquals(List.of(List.of("Real Madrid")), afterZones.getBracketData().getCustomRounds());

        PredictionDataDTO picks = new PredictionDataDTO();
        picks.setCustomRounds(List.of(java.util.Arrays.asList((String) null)));
        Prediction afterPicks = predictionService.createPrediction("owner@test.com", null, picks, 100L);
        assertEquals(java.util.Map.of("", java.util.Map.of("direct", List.of(2L))),
                afterPicks.getBracketData().getStandings(), "quitar los cruces no deja la porra vacía");

        PredictionDataDTO cleared = new PredictionDataDTO();
        cleared.setStandings(java.util.Map.of());
        Prediction afterClearing = predictionService.createPrediction("owner@test.com", null, cleared, 100L);
        assertTrue(afterClearing.getBracketData().getStandings().isEmpty(), "se puede quitar todo lo elegido");
    }

    @Test
    @DisplayName("Temporada completa: sin zonas ni cruces no hay nada que guardar, y sin eliminatorias no se eligen cruces")
    void seasonRejectsEmptyPredictionsAndPicksWithoutKnockouts() {
        Edition season = seasonEdition(app.porrapp.model.SeasonPhase.STANDINGS);
        stubSeasonSave(season);

        BusinessException empty = assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("owner@test.com", null, new PredictionDataDTO(), 100L));
        assertTrue(empty.getMessage().contains("Elige alguna zona"), empty.getMessage());

        PredictionDataDTO picks = new PredictionDataDTO();
        picks.setCustomRounds(List.of(List.of("Real Madrid")));
        BusinessException knockouts = assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("owner@test.com", null, picks, 100L));
        assertTrue(knockouts.getMessage().contains("no predice las eliminatorias"), knockouts.getMessage());
        verify(predictionRepository, never()).save(any());
    }

    @Test
    void othersOnlySeeTheLockedPartsWhileTheRestIsOpen() {
        Edition custom = customEdition(app.porrapp.model.PredictionLockMode.PER_MATCH);
        prediction.setEdition(custom);
        PredictionDataDTO hidden = new PredictionDataDTO();
        CustomLockService.LockState state = lockState(true);
        when(customLockService.state(custom)).thenReturn(state);
        when(customLockService.lockedPartsOnly(eq(state), any())).thenReturn(hidden);

        List<PredictionResponseDTO> list = predictionService.toPredictionDtoList(List.of(prediction), "stranger@test.com");

        assertSame(hidden, list.get(0).getData());
    }

    @Test
    void refusesMissingRequestedEditionInsteadOfSavingInAnotherLeague() {
        group.setId(50L);
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(editionRepository.findByLeagueIdAndStatus(999L, "ACTIVE")).thenReturn(Optional.empty());
        lenient().when(editionRepository.findByLeagueIdAndStatus(50L, "ACTIVE")).thenReturn(Optional.of(edition));
        assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("owner@test.com", "Mi liga", new PredictionDataDTO(), 999L));
        verify(editionRepository, never()).findByLeagueIdAndStatus(50L, "ACTIVE");
        verify(predictionRepository, never()).save(any());
    }

    @Test
    void refusesToSaveWithoutAnExistingUserAccount() {
        when(userAccountRepository.findByGoogleEmail("missing@test.com")).thenReturn(Optional.empty());
        lenient().when(editionRepository.findByLeagueIdAndStatus(50L, "ACTIVE")).thenReturn(Optional.of(edition));
        assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("missing@test.com", "Sin cuenta", new PredictionDataDTO(), null));
        verify(predictionRepository, never()).save(any());
    }

    @Test
    void refusesToCreateAPredictionWithoutALeague() {
        assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("owner@test.com", "Sin liga", new PredictionDataDTO(), null));
        verify(predictionRepository, never()).save(any());
    }

    @Test
    void rejectsChangingHistoricalTopologyThroughUpsert() {
        prediction.setBracketData(new PredictionDataDTO());
        var canonical = new PredictionDataDTO();
        canonical.setTopologyVersion(2);
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(editionRepository.findByLeagueIdAndStatus(100L, "ACTIVE")).thenReturn(Optional.of(edition));
        when(membershipRepository.existsById(any())).thenReturn(true);
        when(predictionRepository.findByUserGoogleEmailAndEditionLeagueId("owner@test.com", 100L)).thenReturn(Optional.of(prediction));
        assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("owner@test.com", "Nueva", canonical, 100L));
        verify(predictionRepository, never()).save(any());
    }

    @Test
    void canonicalPartialPredictionsAreNotFilledWithGuessedFinalistsOnRead() {
        var data = new PredictionDataDTO();
        data.setTopologyVersion(2);
        data.setSf(List.of(List.of("A", "B"), List.of("C", "D")));
        data.setChampion("A");
        predictionService.ensureKnockoutFinals(data);
        assertNull(data.getFinalMatch());
        assertNull(data.getThirdPlaceMatch());
    }

    @BeforeEach
    void setUp() {
        owner = UserAccount.builder()
                .id(10L)
                .googleEmail("owner@test.com")
                .participantName("OwnerUser")
                .build();

        groupAdmin = UserAccount.builder()
                .id(20L)
                .googleEmail("admin@test.com")
                .participantName("GroupAdminUser")
                .build();

        stranger = UserAccount.builder()
                .id(30L)
                .googleEmail("stranger@test.com")
                .participantName("StrangerUser")
                .build();

        group = League.builder()
                .id(100L)
                .name("Liga Amigos")
                .joinCode("AMIGOS")
                .adminUser(groupAdmin)
                .build();

        edition = Edition.builder()
                .id(1L)
                .league(group)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY)
                .competition(app.porrapp.model.Competition.builder().externalId("fifa.world").build())
                .status("ACTIVE")
                .build();

        prediction = Prediction.builder()
                .id(1L)
                .user(owner)
                .edition(edition)
                .name("Porra Ganadora")
                .bracketData(new PredictionDataDTO())
                .paymentStatus("PENDING")
                .build();
    }

    @Test
    void rejectsBracketInMatchDayEdition() {
        edition.setPoolFormat(app.porrapp.model.PoolFormat.MATCH_DAY);
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(editionRepository.findByLeagueIdAndStatus(100L, "ACTIVE")).thenReturn(Optional.of(edition));
        when(membershipRepository.existsById(any())).thenReturn(true);
        assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("owner@test.com", null, new PredictionDataDTO(), 100L));
        verify(predictionRepository, never()).save(any());
    }

    @Test
    @DisplayName("createPrediction rechaza si el usuario no es miembro de la liga privada")
    void cannotCreatePredictionIfNotMemberOfPrivateLeague() {
        edition.setStatus("ACTIVE");
        when(editionRepository.findByLeagueIdAndStatus(100L, "ACTIVE")).thenReturn(Optional.of(edition));
        when(userAccountRepository.findByGoogleEmail("stranger@test.com")).thenReturn(Optional.of(stranger));
        when(membershipRepository.existsById(any(Membership.MembershipId.class))).thenReturn(false);

        BusinessException ex = assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("stranger@test.com", "Mi Porra", new PredictionDataDTO(), 100L)
        );

        assertTrue(ex.getMessage().contains("No perteneces a esta liga privada"));
        verify(predictionRepository, never()).save(any());
    }

    @Test
    @DisplayName("cannotCreatePredictionWhenEditionIsLocked")
    void cannotCreatePredictionWhenEditionIsLocked() {
        edition.setStatus("LOCKED");
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(editionRepository.findByLeagueIdAndStatus(100L, "ACTIVE")).thenReturn(Optional.of(edition));

        assertThrows(BusinessException.class, () ->
                predictionService.createPrediction("owner@test.com", "Mi Porra", new PredictionDataDTO(), 100L)
        );

        verify(predictionRepository, never()).save(any());
    }

    @Test
    @DisplayName("Usuarios desconocidos no ven los pronosticos detallados de otros antes del cierre")
    void otherUsersCannotSeePredictionsBeforeLock() {
        edition.setStatus("ACTIVE");

        List<PredictionResponseDTO> result = predictionService.toPredictionDtoList(List.of(prediction), "stranger@test.com");

        assertNotNull(result);
        assertEquals(1, result.size());
        assertEquals("OwnerUser", result.get(0).getParticipantName());
        assertNull(result.get(0).getData(), "Los datos de la porra ajena deben estar ocultos antes del cierre");
    }

    @Test
    @DisplayName("El dueno de la porra si puede ver sus propios pronosticos antes del cierre")
    void ownerCanSeePredictionsBeforeLock() {
        edition.setStatus("ACTIVE");
        List<PredictionResponseDTO> result = predictionService.toPredictionDtoList(List.of(prediction), "owner@test.com");

        assertNotNull(result);
        assertEquals(1, result.size());
        assertNotNull(result.get(0).getData(), "El dueno debe poder ver sus propios datos");
    }

    @Test
    @DisplayName("Todos los usuarios pueden ver todas las porras una vez alcanzado el cierre")
    void allUsersCanSeePredictionsAfterLock() {
        edition.setStatus("LOCKED");
        List<PredictionResponseDTO> result = predictionService.toPredictionDtoList(List.of(prediction), "stranger@test.com");

        assertNotNull(result);
        assertEquals(1, result.size());
        assertNotNull(result.get(0).getData(), "Tras el cierre, los datos deben ser publicos para todos");
    }

    @Test
    @DisplayName("Consultar el detalle individual de una porra ajena antes del cierre lanza SecurityException")
    void strangerCannotGetSinglePredictionBeforeLock() {
        edition.setStatus("ACTIVE");
        when(predictionRepository.findById(1L)).thenReturn(Optional.of(prediction));

        assertThrows(BusinessException.class, () ->
                predictionService.getPredictionData(1L, "stranger@test.com")
        );
    }

    @Test
    @DisplayName("Quien no es miembro no ve un pronóstico de una liga privada ni tras el cierre")
    void nonMemberCannotGetPrivateLeaguePredictionAfterLock() {
        edition.setStatus("LOCKED");
        when(predictionRepository.findById(1L)).thenReturn(Optional.of(prediction));
        when(userAccountRepository.findByGoogleEmail("stranger@test.com")).thenReturn(Optional.of(stranger));
        when(membershipRepository.existsById(new Membership.MembershipId(30L, 100L))).thenReturn(false);

        assertThrows(BusinessException.class, () -> predictionService.getPredictionData(1L, "stranger@test.com"));
        assertThrows(BusinessException.class, () -> predictionService.getPredictionData(1L, null));
    }

    @Test
    @DisplayName("Un miembro ve los pronósticos de su liga tras el cierre")
    void memberCanGetPrivateLeaguePredictionAfterLock() {
        edition.setStatus("LOCKED");
        when(predictionRepository.findById(1L)).thenReturn(Optional.of(prediction));
        when(userAccountRepository.findByGoogleEmail("admin@test.com")).thenReturn(Optional.of(groupAdmin));
        when(membershipRepository.existsById(new Membership.MembershipId(20L, 100L))).thenReturn(true);

        assertNotNull(predictionService.getPredictionData(1L, "admin@test.com"));
    }

    @Test
    @DisplayName("Los pronósticos de una liga pública los ve cualquiera tras el cierre")
    void publicLeaguePredictionIsPublicAfterLock() {
        League global = League.builder().id(50L).joinCode("ABIERTA").publicLeague(true).build();
        edition.setLeague(global);
        edition.setStatus("LOCKED");
        when(predictionRepository.findById(1L)).thenReturn(Optional.of(prediction));

        assertNotNull(predictionService.getPredictionData(1L, null));
    }

    @Test
    void drawnKnockoutsAcceptLateEntriesForTheRoundsStillOpen() {
        app.porrapp.model.Competition champions = app.porrapp.model.Competition.builder().id(5L)
                .externalId("uefa.champions").formatType("LEAGUE").build();
        Edition knockouts = Edition.builder().league(group).competition(champions)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY)
                .lockMode(app.porrapp.model.PredictionLockMode.PER_ROUND).build();
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(editionRepository.findByLeagueIdAndStatus(100L, "ACTIVE")).thenReturn(Optional.of(knockouts));
        when(membershipRepository.existsById(any())).thenReturn(true);
        when(predictionRepository.findByUserGoogleEmailAndEditionLeagueId("owner@test.com", 100L)).thenReturn(Optional.empty());
        when(customLockService.state(knockouts, java.util.Set.of())).thenReturn(lockState(true));

        predictionService.createPrediction("owner@test.com", "Tarde", new PredictionDataDTO(), 100L);

        verify(customBracketValidator).validate(eq(knockouts), any());
        verify(predictionRepository).save(any());
    }

    @Test
    void lateEntriesInDrawnKnockoutsAreCheckedAgainstTheLockedTies() {
        app.porrapp.model.Competition champions = app.porrapp.model.Competition.builder().id(5L)
                .externalId("uefa.champions").formatType("LEAGUE").build();
        Edition knockouts = Edition.builder().league(group).competition(champions)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY)
                .lockMode(app.porrapp.model.PredictionLockMode.PER_ROUND).build();
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        when(editionRepository.findByLeagueIdAndStatus(100L, "ACTIVE")).thenReturn(Optional.of(knockouts));
        when(membershipRepository.existsById(any())).thenReturn(true);
        when(predictionRepository.findByUserGoogleEmailAndEditionLeagueId("owner@test.com", 100L)).thenReturn(Optional.empty());
        when(customLockService.state(knockouts, java.util.Set.of())).thenReturn(lockState(true));
        doThrow(BusinessException.conflict("Ese cruce ya ha empezado y no se puede cambiar"))
                .when(customLockService).requireLockedPartsUnchanged(any(), isNull(), any());

        assertThrows(BusinessException.class,
                () -> predictionService.createPrediction("owner@test.com", "Tarde", new PredictionDataDTO(), 100L));
        verify(predictionRepository, never()).save(any());
    }

    @Test
    @DisplayName("Una ronda, un grupo o una zona a null se rechaza antes de guardar nada")
    void rejectsNullPartsInsteadOfSavingThem() {
        List<java.util.function.Consumer<PredictionDataDTO>> bodies = List.of(
                data -> data.setCustomRounds(java.util.Arrays.asList(List.of("Betis"), null)),
                data -> data.setCustomSeriesGames(java.util.Collections.singletonList(null)),
                data -> data.setR16(java.util.Collections.singletonList(null)),
                data -> data.setSf(java.util.Collections.singletonList(null)),
                data -> data.setGroups(java.util.Collections.singletonMap("A", null)),
                data -> data.setStandings(java.util.Collections.singletonMap("", null)),
                data -> data.setStandings(java.util.Map.of("", java.util.Collections.singletonMap("top", null))));
        when(userAccountRepository.findByGoogleEmail("owner@test.com")).thenReturn(Optional.of(owner));
        for (var body : bodies) {
            PredictionDataDTO data = new PredictionDataDTO();
            body.accept(data);
            BusinessException error = assertThrows(BusinessException.class, () ->
                    predictionService.createPrediction("owner@test.com", "Mía", data, 100L));
            assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, error.getStatus());
        }
        PredictionDataDTO unfinished = new PredictionDataDTO();
        unfinished.setCustomRounds(List.of(java.util.Arrays.asList("Betis", null), List.of()));
        org.junit.jupiter.api.Assertions.assertFalse(unfinished.hasNullParts());
        verify(predictionRepository, never()).save(any());
    }
}
