package app.porrapp.service.league;

import app.porrapp.service.prediction.MatchPointsService;
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.exception.BusinessException;
import app.porrapp.dto.LeagueScoringDTO;
import app.porrapp.dto.TournamentRoundsDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.Competition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.scoring.ScoringRuleSet;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class LeagueScoringServiceTest {

    private static final String ADMIN = "admin@test.com";
    private static final String MEMBER = "member@test.com";

    @Mock
    private LeagueRepository leagueRepository;
    @Mock
    private EditionRepository editionRepository;
    @Mock
    private LeagueService leagueService;
    @Mock
    private MatchPointsService matchPointsService;
    @Mock
    private ScoreInvalidationService scoreInvalidationService;

    @Mock
    private MatchRepository matchRepository;

    @InjectMocks
    private LeagueScoringService leagueScoringService;

    private League league;
    private Edition edition;

    @BeforeEach
    void setUp() {
        league = League.builder().id(10L).name("Liga de amigos").joinCode("AMIGOS")
                .adminUser(UserAccount.builder().id(1L).googleEmail(ADMIN).build()).build();
        edition = Edition.builder().id(100L).league(league).poolFormat(PoolFormat.MATCH_DAY).pichichi(false)
                .scoringRulesJson(ScoringRuleSet.defaults().toJson()).build();
        when(leagueRepository.findById(10L)).thenReturn(Optional.of(league));
        when(leagueRepository.findWithLockById(10L)).thenReturn(Optional.of(league));
        when(editionRepository.findByLeagueIdAndStatus(10L, "ACTIVE")).thenReturn(Optional.of(edition));
    }

    private void publicLeague() {
        League global = League.builder().id(50L).name("Abierta").joinCode("ABIERTA").publicLeague(true)
                .adminUser(UserAccount.builder().id(1L).googleEmail(ADMIN).build()).build();
        when(leagueRepository.findById(50L)).thenReturn(Optional.of(global));
        when(editionRepository.findByLeagueIdAndStatus(50L, "ACTIVE")).thenReturn(Optional.of(
                Edition.builder().id(1L).league(global).poolFormat(PoolFormat.FULL_BRACKET).build()));
    }

    @Test
    @DisplayName("Un miembro ve la puntuación de su liga, con las reglas por defecto, pero no puede cambiarla")
    void memberReadsTheRulesWithoutEditing() {
        LeagueScoringDTO scoring = leagueScoringService.getScoring(10L, MEMBER);

        verify(leagueService).assertCanView(10L, MEMBER);
        assertFalse(scoring.editable());
        assertEquals("MATCH_DAY", scoring.poolFormat());
        assertFalse(scoring.pichichi());
        assertEquals(ScoringRuleSet.MAX_POINTS, scoring.maxPoints());
        assertEquals(ScoringRuleSet.defaults(), scoring.rules());
        assertEquals(ScoringRuleSet.defaults(), scoring.defaults());
    }

    @Test
    void adminCanEditTheRules() {
        assertTrue(leagueScoringService.getScoring(10L, "ADMIN@test.com").editable());
    }

    @Test
    @DisplayName("Quien no pertenece a una liga privada no ve su puntuación")
    void outsidersCannotReadAPrivateLeague() {
        doThrow(BusinessException.forbidden("No perteneces a esta liga privada"))
                .when(leagueService).assertCanView(10L, "intruso@test.com");

        assertThrows(BusinessException.class, () -> leagueScoringService.getScoring(10L, "intruso@test.com"));
    }

    @Test
    void unknownLeagueIsNotFound() {
        assertThrows(BusinessException.class, () -> leagueScoringService.getScoring(99L, MEMBER));
    }

    @Test
    @DisplayName("Una liga pública se lee sin ser miembro y su administrador la puede editar")
    void publicLeagueBehavesLikeAnyOther() {
        publicLeague();

        assertFalse(leagueScoringService.getScoring(50L, null).editable());
        assertTrue(leagueScoringService.getScoring(50L, ADMIN).editable());
    }

    @Test
    @DisplayName("Solo el administrador puede cambiar la puntuación")
    void onlyTheAdminCanChangeTheRules() {
        ScoringRuleSet rules = ScoringRuleSet.builder().exactScorePoints(8).build();

        assertThrows(BusinessException.class, () -> leagueScoringService.updateScoring(10L, rules, MEMBER));
        assertThrows(BusinessException.class, () -> leagueScoringService.updateScoring(10L, rules, null));
        assertEquals(ScoringRuleSet.defaults(), ScoringRuleSet.forEdition(edition));
        verify(editionRepository, never()).save(any());
        verifyNoInteractions(matchPointsService, scoreInvalidationService);
    }

    @Test
    @DisplayName("Una regla fuera de rango no se guarda")
    void outOfRangeRulesAreRejected() {
        assertThrows(BusinessException.class, () -> leagueScoringService.updateScoring(10L,
                ScoringRuleSet.builder().correctSignPoints(-1).build(), ADMIN));
        assertThrows(BusinessException.class, () -> leagueScoringService.updateScoring(10L,
                ScoringRuleSet.builder().exactScorePoints(ScoringRuleSet.MAX_POINTS + 1).build(), ADMIN));
        assertThrows(BusinessException.class, () -> leagueScoringService.updateScoring(10L, null, ADMIN));

        verify(editionRepository, never()).save(any());
        verifyNoInteractions(matchPointsService, scoreInvalidationService);
    }

    @Test
    @DisplayName("Al cambiar la puntuación se repuntúan los partidos y se invalidan las puntuaciones guardadas")
    void changingTheRulesRecalculatesThePoints() {
        ScoringRuleSet rules = ScoringRuleSet.builder().exactScorePoints(8).correctSignPoints(2).build();

        LeagueScoringDTO scoring = leagueScoringService.updateScoring(10L, rules, ADMIN);

        assertEquals(rules, ScoringRuleSet.forEdition(edition));
        assertEquals(rules, scoring.rules());
        assertTrue(scoring.editable());
        var inOrder = inOrder(editionRepository, matchPointsService, scoreInvalidationService);
        inOrder.verify(editionRepository).save(edition);
        inOrder.verify(matchPointsService).rescoreEdition(edition);
        inOrder.verify(scoreInvalidationService).invalidateEdition(100L);
    }

    private static JsonNode json(ScoringRuleSet rules) {
        return new ObjectMapper().readTree(rules.toJson());
    }

    @Test
    @DisplayName("Si otro administrador ha cambiado la puntuación mientras tanto, no se pisa")
    void doesNotOverwriteWhatAnotherAdminJustSaved() {
        ScoringRuleSet saved = ScoringRuleSet.builder().correctSignPoints(9).build();
        edition.setScoringRulesJson(saved.toJson());
        ScoringRuleSet mine = ScoringRuleSet.builder().exactScorePoints(8).build();

        BusinessException conflict = assertThrows(BusinessException.class,
                () -> leagueScoringService.updateScoring(10L, mine, json(ScoringRuleSet.defaults()), ADMIN));

        assertEquals(409, conflict.getStatus().value());
        assertEquals(saved, ScoringRuleSet.forEdition(edition));
        verifyNoInteractions(matchPointsService, scoreInvalidationService);

        // Con lo guardado ya a la vista, sí; y repetir el mismo guardado (respuesta perdida) no es un conflicto.
        leagueScoringService.updateScoring(10L, mine, json(saved), ADMIN);
        leagueScoringService.updateScoring(10L, mine, json(saved), ADMIN);
        assertEquals(mine, ScoringRuleSet.forEdition(edition));
    }

    @Test
    @DisplayName("Guardar las mismas reglas no recalcula nada")
    void savingTheSameRulesChangesNothing() {
        LeagueScoringDTO scoring = leagueScoringService.updateScoring(10L, ScoringRuleSet.defaults(), ADMIN);

        assertEquals(ScoringRuleSet.defaults(), scoring.rules());
        verify(editionRepository, never()).save(any());
        verifyNoInteractions(matchPointsService, scoreInvalidationService);
    }

    @Test
    @DisplayName("Una edición anterior sin reglas guardadas que recibe las que ya tenía no se recalcula")
    void editionWithoutStoredRulesAndItsOwnRulesIsUnchanged() {
        edition.setScoringRulesJson(null);

        leagueScoringService.updateScoring(10L, ScoringRuleSet.forEdition(edition), ADMIN);

        verify(editionRepository, never()).save(any());
        verifyNoInteractions(matchPointsService, scoreInvalidationService);
    }

    @Test
    @DisplayName("Una liga creada con los valores del Mundial los conserva: los generales solo se le ofrecen")
    void existingLeagueKeepsItsStoredRules() {
        String stored = "{\"groupQualifierPoints\":10,\"groupExactPositionPoints\":10,\"roundOf32Points\":25,"
                + "\"roundOf16Points\":30,\"quarterFinalPoints\":40,\"semiFinalPoints\":60,\"championPoints\":200,"
                + "\"runnerUpPoints\":150,\"thirdPlacePoints\":100,\"fourthPlacePoints\":75,\"topScorerPoints\":200}";
        edition.setScoringRulesJson(stored);

        LeagueScoringDTO scoring = leagueScoringService.getScoring(10L, MEMBER);

        assertEquals(200, scoring.rules().getChampionPoints());
        assertEquals(150, scoring.rules().getRunnerUpPoints());
        assertEquals(25, scoring.rules().getRoundOf32Points());
        assertEquals(10, scoring.rules().getGroupQualifierPoints());
        assertEquals(200, scoring.rules().getTopScorerPoints());
        assertEquals(ScoringRuleSet.defaults(), scoring.defaults());
        assertEquals(50, scoring.defaults().getChampionPoints());
        // Consultarla no reescribe lo guardado.
        assertEquals(stored, edition.getScoringRulesJson());
        verify(editionRepository, never()).save(any());
    }

    @Test
    @DisplayName("Un cuadro propio enseña solo las rondas que juega, sin tercer puesto")
    void ownBracketTellsOnlyTheRoundsItPlays() {
        edition.setPoolFormat(PoolFormat.KNOCKOUTS_ONLY);
        edition.setCompetition(Competition.builder().id(9L).ownerLeague(league).build());
        when(matchRepository.findByCompetitionId(9L)).thenReturn(List.of());
        assertEquals(new TournamentRoundsDTO("r32", false), leagueScoringService.getScoring(10L, ADMIN).tournamentRounds());

        when(matchRepository.findByCompetitionId(9L)).thenReturn(List.of(Match.builder().id(1L).round("bracket-1").build(),
                Match.builder().id(2L).round("bracket-1").build(), Match.builder().id(3L).round("bracket-2").build()));
        assertEquals(new TournamentRoundsDTO("sf", false), leagueScoringService.getScoring(10L, ADMIN).tournamentRounds());

        // Con las semifinales puestas y la final sin crear, sus puntos ya cuentan.
        when(matchRepository.findByCompetitionId(9L)).thenReturn(List.of(Match.builder().id(1L).round("bracket-1").build(),
                Match.builder().id(2L).round("bracket-1").build()));
        assertEquals(new TournamentRoundsDTO("sf", false), leagueScoringService.getScoring(10L, ADMIN).tournamentRounds());

        when(matchRepository.findByCompetitionId(9L)).thenReturn(List.of(Match.builder().id(1L).round("bracket-1").build()));
        assertEquals(new TournamentRoundsDTO("final", false), leagueScoringService.getScoring(10L, ADMIN).tournamentRounds());
    }
}
