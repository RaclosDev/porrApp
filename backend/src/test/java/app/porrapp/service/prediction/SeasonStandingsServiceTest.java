package app.porrapp.service.prediction;

import app.porrapp.dto.LeagueStandingDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.SeasonFormat;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.SeasonStanding;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.SeasonStandingRepository;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.service.tournament.CompetitionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.stream.LongStream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SeasonStandingsServiceTest {

    private static final long COMPETITION_ID = 7L;
    private static final Instant FIRST_MATCH = Instant.parse("2026-09-15T16:45:00Z");

    /** Formato pequeño: 1-2 directo, 3-4 playoff y del 5 al último fuera. */
    private static final SeasonFormat SMALL = new SeasonFormat(2024, 4, List.of(
            new SeasonFormat.Zone("direct", "Octavos de final", 1, 2, SeasonFormat.Tone.top),
            new SeasonFormat.Zone("playoff", "Playoff", 3, 4, SeasonFormat.Tone.middle),
            new SeasonFormat.Zone("out", "Eliminado", 5, -1, SeasonFormat.Tone.bottom)), null, true);

    private CompetitionService competitionService;
    private MatchRepository matchRepository;
    private SeasonStandingsService service;
    private Edition edition;

    @BeforeEach
    void setUp() {
        competitionService = mock(CompetitionService.class);
        matchRepository = mock(MatchRepository.class);
        service = new SeasonStandingsService(competitionService, mock(SeasonStandingRepository.class), matchRepository);
        Competition champions = Competition.builder().id(COMPETITION_ID).externalId("uefa.champions")
                .season("2026/27").build();
        edition = Edition.builder().competition(champions).poolFormat(PoolFormat.SEASON)
                .seasonPhases(EnumSet.of(SeasonPhase.STANDINGS, SeasonPhase.KNOCKOUTS)).lockOffsetMinutes(5).build();
        List<LeagueStandingDTO> table = new ArrayList<>();
        LongStream.rangeClosed(1, 36).forEach(team -> table.add(LeagueStandingDTO.builder()
                .rank((int) team).teamId(team).build()));
        table.add(LeagueStandingDTO.builder().rank(37).teamName("Sin catálogo").build());
        when(competitionService.getStandings(COMPETITION_ID)).thenReturn(table);
    }

    @Test
    @DisplayName("Se cierra al empezar el primer partido de la fase regular, con el margen de la liga")
    void locksWithTheFirstRegularMatch() {
        when(matchRepository.findFirstRegularPhaseDate(COMPETITION_ID)).thenReturn(FIRST_MATCH);

        assertEquals(FIRST_MATCH.minusSeconds(300), service.lockAt(edition));
        assertFalse(service.locked(edition, FIRST_MATCH.minusSeconds(301)));
        assertTrue(service.locked(edition, FIRST_MATCH.minusSeconds(300)));
    }

    @Test
    @DisplayName("Sin partidos de la fase regular o sin la fase de zonas no hay cierre")
    void noLockWithoutRegularMatchesOrPhase() {
        assertNull(service.lockAt(edition));
        assertFalse(service.locked(edition, FIRST_MATCH));

        edition.setSeasonPhases(EnumSet.of(SeasonPhase.KNOCKOUTS));
        when(matchRepository.findFirstRegularPhaseDate(COMPETITION_ID)).thenReturn(FIRST_MATCH);
        assertNull(service.lockAt(edition));
    }

    @Test
    @DisplayName("Solo entran en la predicción los equipos que casan con el catálogo")
    void tablesKeepCatalogTeams() {
        Map<String, List<LeagueStandingDTO>> tables = service.tables(edition.getCompetition());

        assertEquals(1, tables.size());
        assertEquals(36, tables.get("").size());
    }

    @Test
    @DisplayName("Falta algo por elegir hasta llenar las zonas que se eligen, y nunca con la predicción cerrada")
    void incompleteUntilEveryPickedZoneIsFull() {
        Instant before = FIRST_MATCH.minusSeconds(3600);
        assertFalse(service.incomplete(edition, null, before), "sin partidos aún no hay nada que elegir");

        when(matchRepository.findFirstRegularPhaseDate(COMPETITION_ID)).thenReturn(FIRST_MATCH);
        List<Long> direct = LongStream.rangeClosed(1, 8).boxed().toList();
        List<Long> playoff = LongStream.rangeClosed(9, 24).boxed().toList();
        assertTrue(service.incomplete(edition, null, before));
        assertTrue(service.incomplete(edition, Map.of("", Map.of("direct", direct)), before));
        assertFalse(service.incomplete(edition, Map.of("", Map.of("direct", direct, "playoff", playoff)), before));
        assertFalse(service.incomplete(edition, null, FIRST_MATCH), "cerrada");
    }

    @Test
    @DisplayName("Se puede guardar a medias, sin pasarse de las plazas de cada zona")
    void acceptsPartialPicksWithinPlaces() {
        assertDoesNotThrow(() -> service.validate(edition, Map.of("", Map.of(
                "direct", List.of(1L, 2L, 3L, 4L, 5L, 6L, 7L, 8L),
                "playoff", List.of(9L, 10L)))));
        assertDoesNotThrow(() -> service.validate(edition, Map.of()));
        assertDoesNotThrow(() -> service.validate(edition, null));
    }

    @Test
    @DisplayName("Rechaza zonas llenas de más, equipos repetidos o ajenos, la zona deducida y tablas que no existen")
    void rejectsInvalidPicks() {
        List<Long> nine = LongStream.rangeClosed(1, 9).boxed().toList();
        assertInvalid(Map.of("", Map.of("direct", nine)), "caben 8");
        assertInvalid(Map.of("", Map.of("direct", List.of(1L), "playoff", List.of(1L))), "dos zonas");
        assertInvalid(Map.of("", Map.of("direct", List.of(99L))), "no juega");
        assertInvalid(Map.of("", Map.of("out", List.of(30L))), "no se elige");
        assertInvalid(Map.of("Grupo Z", Map.of("direct", List.of(1L))), "no es de esta competición");
    }

    @Test
    @DisplayName("Una liga sin la fase de zonas no acepta clasificación")
    void rejectsWithoutPhase() {
        edition.setSeasonPhases(EnumSet.of(SeasonPhase.MATCHDAYS));

        assertInvalid(Map.of("", Map.of("direct", List.of(1L))), "no predice la clasificación");
    }

    @Test
    @DisplayName("La pantalla recibe cada tabla con sus equipos, las zonas con sus plazas y la zona deducida")
    void pickerListsTablesZonesAndPlaces() {
        when(matchRepository.findFirstRegularPhaseDate(COMPETITION_ID)).thenReturn(FIRST_MATCH);

        var picker = service.picker(edition, FIRST_MATCH.minusSeconds(3600));

        assertFalse(picker.locked());
        assertEquals(FIRST_MATCH.minusSeconds(300), picker.lockAt());
        var table = picker.tables().get(0);
        assertNull(table.title());
        assertEquals(36, table.teams().size());
        assertEquals(List.of(8, 16), table.zones().stream().map(zone -> zone.places()).toList());
        assertEquals("out", table.deducedZone().key());
        assertEquals(12, table.deducedZone().places());
        assertTrue(service.picker(edition, FIRST_MATCH).locked());

        edition.setSeasonPhases(EnumSet.of(SeasonPhase.MATCHDAYS));
        assertThrows(BusinessException.class, () -> service.picker(edition, FIRST_MATCH));
    }

    @Test
    @DisplayName("Terminada la fase regular, la pantalla dice en qué zona acabó cada equipo; antes, no")
    void pickerTellsWhereEachTeamFinished() {
        SeasonStandingRepository frozen = mock(SeasonStandingRepository.class);
        var closed = new SeasonStandingsService(competitionService, frozen, matchRepository);
        assertNull(closed.picker(edition, FIRST_MATCH).tables().get(0).teams().get(0).finalZone());

        when(frozen.findByIdCompetitionId(COMPETITION_ID)).thenReturn(frozen(6));
        var teams = closed.picker(edition, FIRST_MATCH).tables().get(0).teams();
        assertEquals(List.of("direct", "direct", "playoff", "playoff", "out", "out"),
                teams.subList(0, 6).stream().map(team -> team.finalZone()).toList());
        assertNull(teams.get(6).finalZone());
    }

    @Test
    @DisplayName("Puntúa cada equipo en su zona y la zona deducida solo con la tabla completa")
    void scoresTeamsInTheirZone() {
        List<SeasonStanding> frozen = frozen(6);
        ScoringRuleSet rules = ScoringRuleSet.builder().build();

        SeasonStandingsService.Score complete = SeasonStandingsService.score(Map.of("", Map.of(
                "direct", List.of(1L, 3L), "playoff", List.of(2L, 4L))), frozen, SMALL, rules);
        // Aciertos: 1 en directo, 4 en playoff y 5 y 6 fuera (deducidos): 4 equipos × 2 puntos.
        assertEquals(8, complete.points());
        assertEquals("Clasificación: 4 equipos en su zona", complete.log().get(0).getMsg());

        SeasonStandingsService.Score partial = SeasonStandingsService.score(Map.of("", Map.of(
                "direct", List.of(1L))), frozen, SMALL, rules);
        assertEquals(2, partial.points(), "sin la tabla completa no se deduce a nadie fuera");
    }

    @Test
    @DisplayName("Sin tabla congelada o sin predicción no puntúa")
    void noScoreWithoutFrozenTable() {
        ScoringRuleSet rules = ScoringRuleSet.builder().build();
        Map<String, Map<String, List<Long>>> picks = Map.of("", Map.of("direct", List.of(1L)));

        assertEquals(0, SeasonStandingsService.score(picks, List.of(), SMALL, rules).points());
        assertEquals(0, SeasonStandingsService.score(Map.of(), frozen(6), SMALL, rules).points());
        assertEquals(0, SeasonStandingsService.score(Map.of("Otra", Map.of("direct", List.of(1L))), frozen(6),
                SMALL, rules).points());
    }

    private void assertInvalid(Map<String, Map<String, List<Long>>> standings, String message) {
        BusinessException error = assertThrows(BusinessException.class, () -> service.validate(edition, standings));
        assertTrue(error.getMessage().contains(message), error.getMessage());
    }

    private static List<SeasonStanding> frozen(int size) {
        List<SeasonStanding> rows = new ArrayList<>();
        for (int rank = 1; rank <= size; rank++) {
            SeasonFormat.Zone zone = SMALL.zoneOf(rank, size);
            rows.add(new SeasonStanding(new SeasonStanding.Key(COMPETITION_ID, "", (long) rank), rank,
                    zone == null ? null : zone.key(), FIRST_MATCH));
        }
        return rows;
    }
}
