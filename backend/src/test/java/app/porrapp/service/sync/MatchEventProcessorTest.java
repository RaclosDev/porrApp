package app.porrapp.service.sync;

import app.porrapp.service.tournament.TopScorerService;
import app.porrapp.service.prediction.MatchPointsService;
import app.porrapp.service.notification.WebSocketService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import app.porrapp.model.Competition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Team;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class MatchEventProcessorTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Mock private TeamRepository teamRepository;
    @Mock private app.porrapp.repository.CompetitionTeamRepository competitionTeamRepository;
    @Mock private MatchRepository matchRepository;
    @Mock private MatchPointsService matchPointsService;
    @Mock private TopScorerService topScorerService;
    @Mock private WebSocketService webSocketService;
    @Mock private MatchResultGuard resultGuard;

    private EventTeams eventTeams;
    private MatchEventProcessor processor;

    private Map<String, Team> cache;
    private Team spain;
    private Team uruguay;
    private final Competition worldCup = Competition.builder().id(2L).name("FIFA World Cup 2026")
            .externalId(Competition.WORLD_CUP_EXTERNAL_ID).formatType("TOURNAMENT").build();

    @BeforeEach
    void setUp() {
        eventTeams = new EventTeams(teamRepository, competitionTeamRepository);
        processor = new MatchEventProcessor(eventTeams, matchRepository, matchPointsService, webSocketService, null,
                resultGuard);
        spain = Team.builder().id(1L).name("España").nameEn("Spain").externalId("soccer-164").build();
        uruguay = Team.builder().id(2L).name("Uruguay").nameEn("Uruguay").externalId("soccer-212").build();
        cache = new HashMap<>(Map.of("soccer-164", spain, "soccer-212", uruguay));
    }

    private JsonNode event(String state, boolean completed, String note, String homeScore, String awayScore,
                           String homeName, String homeId, String awayName, String awayId, String details) throws Exception {
        return JSON.readTree("""
                {"id": "401", "date": "2026-06-15T19:00Z",
                 "competitions": [{
                   "altGameNote": "%s",
                   "status": {"displayClock": "90'", "type": {"state": "%s", "completed": %s}},
                   "competitors": [
                     {"homeAway": "home", "score": "%s", "team": {"displayName": "%s", "id": "%s"}},
                     {"homeAway": "away", "score": "%s", "team": {"displayName": "%s", "id": "%s"}}
                   ],
                   "details": %s
                 }]}
                """.formatted(note, state, completed, homeScore, homeName, homeId, awayScore, awayName, awayId, details));
    }

    private Match savedMatch() {
        ArgumentCaptor<Match> captor = ArgumentCaptor.forClass(Match.class);
        verify(matchRepository).save(captor.capture());
        return captor.getValue();
    }

    @Test
    @DisplayName("Si se mueve un cruce con los dos rivales conocidos, conserva su sitio en el cuadro; antes, no")
    void movingADrawnTieKeepsItsPlaceInTheBracket() throws Exception {
        java.time.Instant before = java.time.Instant.parse("2026-06-12T19:00:00Z");
        Match drawn = Match.builder().id(7L).externalId("401").competition(worldCup).homeTeam(spain).awayTeam(uruguay)
                .matchDate(before).build();
        Match undrawn = Match.builder().id(8L).externalId("401").competition(worldCup).homeTeam(spain)
                .matchDate(before).build();
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(drawn), Optional.of(undrawn));
        var event = event("pre", false, "Group H", "0", "0", "Spain", "164", "Uruguay", "212", "[]");

        processor.process(event, cache, new SyncBatch(worldCup));
        processor.process(event, cache, new SyncBatch(worldCup));

        assertEquals(before, drawn.getBracketDate());
        assertNotEquals(before, drawn.getMatchDate());
        assertNull(undrawn.getBracketDate());
        assertNotEquals(before, undrawn.getMatchDate());
    }

    @Test
    @DisplayName("Una roja directa resta lo que diga el reglamento del torneo: 4 en el Mundial y 3 en la Eurocopa")
    void aDirectRedCardCostsWhatTheTournamentRulesSay() throws Exception {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        Competition euro = Competition.builder().id(9L).name("UEFA Euro 2024").externalId("uefa.euro")
                .formatType("TOURNAMENT").build();
        String cards = """
                [{"yellowCard": true, "team": {"id": "164"}, "athletesInvolved": [{"id": "p1"}]},
                 {"yellowCard": true, "team": {"id": "164"}, "athletesInvolved": [{"id": "p1"}]},
                 {"redCard": true, "team": {"id": "212"}, "athletesInvolved": [{"id": "p9"}]}]
                """;

        processor.process(event("post", true, "Group H", "2", "1", "Spain", "164", "Uruguay", "212", cards), cache,
                new SyncBatch(euro));

        Match match = savedMatch();
        assertEquals(-3, match.getHomeFairPlay(), "amarilla (-1) + segunda amarilla (-2)");
        assertEquals(-3, match.getAwayFairPlay(), "roja directa en la UEFA");
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"", "mañana"})
    @DisplayName("Sin fecha, o con una que no se entiende, el partido conserva la que tenía y su cierre")
    void anEventWithoutADateKeepsTheStoredOne(String date) throws Exception {
        Instant stored = Instant.parse("2026-06-15T19:00:00Z");
        Match match = Match.builder().id(5L).externalId("401").competition(worldCup).homeTeam(spain).awayTeam(uruguay)
                .matchDate(stored).build();
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(match));
        var event = (tools.jackson.databind.node.ObjectNode) event("pre", false, "Group H", "0", "0", "Spain", "164",
                "Uruguay", "212", "[]");
        if (date.isEmpty()) event.remove("date");
        else event.put("date", date);
        SyncBatch batch = new SyncBatch(worldCup);

        processor.process(event, cache, batch);

        assertEquals(stored, match.getMatchDate());
        assertFalse(batch.firstTime("sin-fecha"), "queda avisado una vez por pasada");
    }

    @Test
    @DisplayName("Si falla la puntuación de un final ya puntuado en directo, la pasada siguiente la repite")
    void aFailedFinalScoringIsRetried() throws Exception {
        Match match = Match.builder().id(5L).externalId("401").competition(worldCup).homeTeam(spain).awayTeam(uruguay)
                .homeScore(1).awayScore(0).status(MatchStatusNormalized.LIVE).build();
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(match));
        var end = event("post", true, "Group H", "2", "1", "Spain", "164", "Uruguay", "212", "[]");
        org.mockito.Mockito.doThrow(new IllegalStateException("sin conexión")).doNothing()
                .when(matchPointsService).evaluatePredictionsForMatch(match);

        processor.process(end, cache, new SyncBatch(worldCup));
        verify(matchRepository).setScoringPending(5L, true);

        // La pasada siguiente lee el partido otra vez, ya marcado y sin ningún cambio.
        match.setScoringPending(true);
        processor.process(end, cache, new SyncBatch(worldCup));

        verify(matchPointsService, org.mockito.Mockito.times(2)).evaluatePredictionsForMatch(match);
        verify(matchRepository).setScoringPending(5L, false);
    }

    @Test
    @DisplayName("De en juego a sin empezar pierde los puntos provisionales; uno que no había empezado no se toca")
    void goingBackToScheduledClearsTheProvisionalPoints() throws Exception {
        Match match = Match.builder().id(5L).externalId("401").competition(worldCup).homeTeam(spain).awayTeam(uruguay)
                .homeScore(1).awayScore(0).finished(false).status(MatchStatusNormalized.LIVE).build();
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(match));
        var event = event("pre", false, "Group H", "0", "0", "Spain", "164", "Uruguay", "212", "[]");

        processor.process(event, cache, new SyncBatch(worldCup));
        assertEquals(MatchStatusNormalized.SCHEDULED, match.getStatus());
        verify(matchPointsService).clearMatchPoints(match);

        processor.process(event, cache, new SyncBatch(worldCup));
        verify(matchPointsService, org.mockito.Mockito.times(1)).clearMatchPoints(match);
        verify(matchPointsService, never()).evaluatePredictionsForMatch(any());
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.CsvSource({"STATUS_CANCELED,CANCELLED", "STATUS_POSTPONED,POSTPONED", "STATUS_SUSPENDED,SUSPENDED", "STATUS_ABANDONED,ABANDONED"})
    void preservesProviderInterruptionStatus(String external, MatchStatusNormalized expected) throws Exception {
        var event = event("pre", false, "Group H", "0", "0", "Spain", "164", "Uruguay", "212", "[]");
        ((tools.jackson.databind.node.ObjectNode) event.path("competitions").get(0).path("status").path("type"))
                .put("name", external);

        processor.process(event, cache, new SyncBatch(worldCup));

        assertEquals(expected, savedMatch().getStatus());
        verify(matchPointsService, never()).evaluatePredictionsForMatch(any());
    }

    @Test
    @DisplayName("Un partido de grupo terminado guarda marcador, grupo, fair play y evalúa pronósticos")
    void savesFinishedGroupMatch() throws Exception {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        String cards = """
                [{"yellowCard": true, "team": {"id": "164"}, "athletesInvolved": [{"id": "p1"}]},
                 {"yellowCard": true, "team": {"id": "164"}, "athletesInvolved": [{"id": "p1"}]},
                 {"redCard": true, "team": {"id": "212"}, "athletesInvolved": [{"id": "p9"}]}]
                """;
        SyncBatch batch = new SyncBatch(worldCup);

        processor.process(event("post", true, "Group H", "2", "1", "Spain", "164", "Uruguay", "212", cards), cache, batch);

        Match match = savedMatch();
        assertSame(spain, match.getHomeTeam());
        assertSame(uruguay, match.getAwayTeam());
        assertEquals(2, match.getHomeScore());
        assertEquals(1, match.getAwayScore());
        assertEquals("H", match.getGroupName());
        assertEquals("group", match.getRound());
        assertTrue(match.getFinished());
        assertEquals(MatchStatusNormalized.FINISHED, match.getStatus());
        assertEquals(-3, match.getHomeFairPlay(), "amarilla (-1) + segunda amarilla (-2)");
        assertEquals(-4, match.getAwayFairPlay(), "roja directa");
        assertEquals(1, batch.matchesUpdated());
        verify(matchPointsService).evaluatePredictionsForMatch(match);
        verify(topScorerService, never()).refresh(org.mockito.ArgumentMatchers.any());
        verify(webSocketService).broadcastMatchScore(any(), eq("España"), eq("Uruguay"), eq(2), eq(1), eq("FINISHED"));
    }

    @Test
    @DisplayName("Una serie del LoL guarda al mejor de cuántas partidas se juega")
    void savesTheBestOfOfALolSeries() throws Exception {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        var event = event("pre", false, "Semifinals", "", "", "Spain", "164", "Uruguay", "212", "[]");
        ((tools.jackson.databind.node.ObjectNode) event.path("competitions").get(0)).put("bestOf", 5);

        processor.process(event, cache, new SyncBatch(worldCup));

        assertEquals(5, savedMatch().getBestOf());
    }

    @Test
    @DisplayName("Asigna la ronda de eliminatoria a partir de las notas del evento")
    void parsesKnockoutRound() throws Exception {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());

        processor.process(event("pre", false, "Round of 16", "", "", "Spain", "164", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        Match match = savedMatch();
        assertEquals("r16", match.getRound());
        assertNull(match.getHomeScore());
        assertFalse(match.getFinished());
        verifyNoInteractions(matchPointsService);
    }

    @Test
    @DisplayName("El partido por el tercer puesto sale de season.slug, no como partido de grupo")
    void parsesThirdPlaceFromSeasonSlug() throws Exception {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        JsonNode event = event("pre", false, "FIFA World Cup, 3rd-Place Match", "", "", "Spain", "164", "Uruguay", "212", "[]");
        ((tools.jackson.databind.node.ObjectNode) event).putObject("season").put("slug", "3rd-place-match");

        processor.process(event, cache, new SyncBatch(worldCup));

        assertEquals("third", savedMatch().getRound());
    }

    @Test
    @DisplayName("Sin season.slug, la nota \"3rd-Place Match\" también se reconoce como tercer puesto")
    void parsesHyphenatedThirdPlaceNote() throws Exception {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());

        processor.process(event("pre", false, "FIFA World Cup, 3rd-Place Match", "", "", "Spain", "164", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        assertEquals("third", savedMatch().getRound());
    }

    @Test
    @DisplayName("Un partido del Clausura no se guarda mientras la competición sigue el Apertura")
    void matchesOfAnotherTournamentAreNotSaved() throws Exception {
        Competition apertura = Competition.builder().id(14L).name("Liga BBVA MX").externalId("mex.1")
                .formatType("LEAGUE").season("Apertura 2026").build();
        JsonNode clausura = event("pre", false, "", "", "", "América", "227", "Toluca", "223", "[]");
        ((tools.jackson.databind.node.ObjectNode) clausura).put("date", "2027-01-09T01:00Z")
                .putObject("season").put("year", 2026).put("slug", "torneo-clausura");

        processor.process(clausura, cache, new SyncBatch(apertura));

        verifyNoInteractions(matchRepository, teamRepository);
    }

    @Test
    @DisplayName("Las eliminatorias de un torneo corto y sus repescas no son jornadas")
    void mapsTheKnockoutsOfAShortTournament() {
        assertEquals("r16", EventRounds.fromSlug("apertura---round-of-16"));
        assertEquals("qf", EventRounds.fromSlug("clausura---quarterfinals"));
        assertEquals("final", EventRounds.fromSlug("apertura---finals"));
        assertEquals("playoff", EventRounds.fromSlug("clausura-2026---7th-seed-game"));
        assertNull(EventRounds.fromSlug("torneo-clausura"));
        assertNull(EventRounds.fromSlug("group-stage---otra-cosa"));
    }

    @Test
    @DisplayName("Cada season.slug de ESPN se traduce a su ronda")
    void mapsEverySeasonSlug() {
        assertEquals("playin", EventRounds.fromSlug("play-in"));
        assertEquals("group", EventRounds.fromSlug("group-stage"));
        assertEquals("r32", EventRounds.fromSlug("round-of-32"));
        assertEquals("r16", EventRounds.fromSlug("round-of-16"));
        assertEquals("qf", EventRounds.fromSlug("quarterfinals"));
        assertEquals("sf", EventRounds.fromSlug("semifinals"));
        assertEquals("third", EventRounds.fromSlug("3rd-place-match"));
        assertEquals("final", EventRounds.fromSlug("final"));
        assertEquals("playoff", EventRounds.fromSlug("knockout-round-playoffs"));
        assertEquals("round1", EventRounds.fromSlug("first-round"));
        assertEquals("round2", EventRounds.fromSlug("second-round"));
        assertEquals("qualifying", EventRounds.fromSlug("qualifying-round"));
        assertEquals("roundrobin", EventRounds.fromSlug("round-robin"));
        assertNull(EventRounds.fromSlug("league-phase"));
        assertNull(EventRounds.fromSlug(null));
    }

    @Test
    @DisplayName("Un tenista que aún no estaba guardado se crea con el partido, con su bandera")
    void createsATennisPlayerThatArrivesWithItsMatch() throws Exception {
        Competition paris = Competition.builder().id(7L).name("Masters de París").externalId("tennis.atp.13")
                .formatType("TOURNAMENT").build();
        when(teamRepository.save(any(Team.class))).thenAnswer(invocation -> invocation.getArgument(0));
        JsonNode event = JSON.readTree("""
                {"id": "tennis-186507", "date": "2026-11-08T14:00Z", "season": {"slug": "final"},
                 "competitions": [{"altGameNote": "", "status": {"type": {"name": "STATUS_SCHEDULED", "state": "pre", "completed": false}},
                   "competitors": [
                     {"homeAway": "home", "winner": false, "team": {"id": "tennis-1", "displayName": "Ben Shelton", "logo": "https://flags/usa.png"}},
                     {"homeAway": "away", "winner": false, "team": {"id": "tennis-2", "displayName": "Carlos Alcaraz", "logo": "https://flags/esp.png"}}]}]}
                """);

        processor.process(event, cache, new SyncBatch(paris));

        Match saved = savedMatch();
        assertEquals("Ben Shelton", saved.getHomeTeam().getName());
        assertEquals("https://flags/esp.png", saved.getAwayTeam().getLogoUrl());
        assertEquals("tennis-2", saved.getAwayTeam().getExternalId());
        assertEquals("final", saved.getRound());
        assertSame(saved.getAwayTeam(), cache.get("tennis-2"));
    }

    @Test
    @DisplayName("Descarta huecos del calendario sin ningún equipo conocido")
    void skipsEventsWithoutKnownTeams() throws Exception {
        Team placeholder = Team.builder().id(99L).name(Team.PLACEHOLDER_NAME).nameEn(Team.PLACEHOLDER_NAME_EN).build();
        when(teamRepository.findCatalogByName(Team.PLACEHOLDER_NAME)).thenReturn(Optional.of(placeholder));

        processor.process(event("pre", false, "Final", "", "", "Winner SF1", "9001", "Winner SF2", "9002", "[]"),
                cache, new SyncBatch(worldCup));

        verify(matchRepository, never()).save(any());
    }

    @Test
    @DisplayName("No guarda nada si el partido no ha cambiado")
    void doesNotSaveUnchangedMatch() throws Exception {
        JsonNode e = event("pre", false, "Group H", "", "", "Spain", "164", "Uruguay", "212", "[]");
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        processor.process(e, cache, new SyncBatch(worldCup));
        Match stored = savedMatch();
        stored.setId(10L);

        reset(matchRepository);
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(stored));
        SyncBatch second = new SyncBatch(worldCup);
        processor.process(e, cache, second);

        verify(matchRepository, never()).save(any());
        assertEquals(0, second.matchesUpdated());
    }

    @Test
    @DisplayName("Un gol en directo actualiza el ranking provisional; el final confirma el resultado")
    void flagsLiveAndFinalScoreChanges() throws Exception {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        processor.process(event("in", false, "Round of 16", "1", "0", "Spain", "164", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));
        Match stored = savedMatch();
        stored.setId(10L);
        reset(matchRepository);
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(stored));

        SyncBatch goal = new SyncBatch(worldCup);
        processor.process(event("in", false, "Round of 16", "2", "0", "Spain", "164", "Uruguay", "212", "[]"),
                cache, goal);
        assertEquals(1, goal.matchesUpdated());
        assertTrue(goal.resultsChanged());

        SyncBatch fullTime = new SyncBatch(worldCup);
        processor.process(event("post", true, "Round of 16", "2", "0", "Spain", "164", "Uruguay", "212", "[]"),
                cache, fullTime);
        assertTrue(fullTime.resultsChanged());
    }

    @Test
    @DisplayName("Los equipos cargados de nuevo con el partido no cuentan como cambio")
    void comparesTeamsById() throws Exception {
        JsonNode e = event("post", true, "Group H", "2", "1", "Spain", "164", "Uruguay", "212", "[]");
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        processor.process(e, cache, new SyncBatch(worldCup));
        Match stored = savedMatch();
        stored.setId(10L);
        stored.setHomeTeam(Team.builder().id(spain.getId()).name(spain.getName()).build());
        stored.setAwayTeam(Team.builder().id(uruguay.getId()).name(uruguay.getName()).build());

        reset(matchRepository);
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(stored));
        SyncBatch second = new SyncBatch(worldCup);
        processor.process(e, cache, second);

        verify(matchRepository, never()).save(any());
        assertFalse(second.resultsChanged());
    }

    /** Partido ya guardado y terminado con el marcador dado. */
    private Match storedFinishedMatch(String homeScore, String awayScore) throws Exception {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        processor.process(event("post", true, "Group H", homeScore, awayScore, "Spain", "164", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));
        Match stored = savedMatch();
        stored.setId(10L);
        reset(matchRepository, matchPointsService, topScorerService);
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(stored));
        return stored;
    }

    @Test
    @DisplayName("Si ESPN corrige el marcador de un partido terminado, se vuelven a puntuar sus pronósticos")
    void reevaluatesWhenAFinishedScoreIsCorrected() throws Exception {
        Match stored = storedFinishedMatch("2", "1");
        SyncBatch batch = new SyncBatch(worldCup);

        processor.process(event("post", true, "Group H", "2", "2", "Spain", "164", "Uruguay", "212", "[]"), cache, batch);

        assertEquals(2, stored.getAwayScore());
        verify(matchRepository).save(stored);
        verify(matchPointsService).evaluatePredictionsForMatch(stored);
        verify(topScorerService, never()).refresh(org.mockito.ArgumentMatchers.any());
        assertTrue(batch.resultsChanged());
    }

    @Test
    @DisplayName("Si se corrige solo el ganador (una retirada en tenis), también se vuelven a puntuar")
    void reevaluatesWhenOnlyTheWinnerIsCorrected() throws Exception {
        Match stored = storedFinishedMatch("1", "1");
        stored.setWinnerTeam(spain);
        JsonNode corrected = event("post", true, "Group H", "1", "1", "Spain", "164", "Uruguay", "212", "[]");
        ((tools.jackson.databind.node.ObjectNode) corrected.path("competitions").get(0).path("competitors").get(1))
                .put("winner", true);

        processor.process(corrected, cache, new SyncBatch(worldCup));

        assertSame(uruguay, stored.getWinnerTeam());
        verify(matchPointsService).evaluatePredictionsForMatch(stored);
    }

    @Test
    @DisplayName("Un resultado retenido por la guarda mantiene el marcador guardado y no repuntúa")
    void keepsTheStoredResultWhileTheGuardHoldsIt() throws Exception {
        Match stored = storedFinishedMatch("2", "1");
        when(resultGuard.holdsResult(eq(stored), eq(3), eq(1), any(), eq(MatchStatusNormalized.FINISHED)))
                .thenReturn(true);
        SyncBatch batch = new SyncBatch(worldCup);

        processor.process(event("post", true, "Group H", "3", "1", "Spain", "164", "Uruguay", "212", "[]"), cache, batch);

        assertEquals(2, stored.getHomeScore());
        assertEquals(1, stored.getAwayScore());
        assertTrue(stored.getFinished());
        verify(matchPointsService, never()).evaluatePredictionsForMatch(any());
        assertFalse(batch.resultsChanged());
    }

    @Test
    @DisplayName("Un marcador vacío del proveedor no borra el que ya estaba guardado")
    void anEmptyScoreDoesNotEraseTheStoredOne() throws Exception {
        Match stored = storedFinishedMatch("2", "1");

        processor.process(event("post", true, "Group H", "", "", "Spain", "164", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        assertEquals(2, stored.getHomeScore());
        assertEquals(1, stored.getAwayScore());
    }

    @Test
    @DisplayName("Una tarjeta corregida en un partido terminado cambia el desempate de grupos: cuenta como resultado")
    void flagsFairPlayCorrectionsOfFinishedMatches() throws Exception {
        Match stored = storedFinishedMatch("2", "1");
        String lateCard = """
                [{"yellowCard": true, "team": {"id": "212"}, "athletesInvolved": [{"id": "p9"}]}]
                """;
        SyncBatch batch = new SyncBatch(worldCup);

        processor.process(event("post", true, "Group H", "2", "1", "Spain", "164", "Uruguay", "212", lateCard), cache, batch);

        assertEquals(-1, stored.getAwayFairPlay());
        assertTrue(batch.resultsChanged());
    }

    @Test
    @DisplayName("Un partido terminado con pronósticos sin puntuar se puntúa aunque no cambie")
    void evaluatesUnscoredPredictionsOfAnUnchangedFinishedMatch() throws Exception {
        Match stored = storedFinishedMatch("2", "1");
        when(matchPointsService.hasUnscoredPredictions(10L)).thenReturn(true);

        processor.process(event("post", true, "Group H", "2", "1", "Spain", "164", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        verify(matchRepository, never()).save(any());
        verify(matchPointsService).evaluatePredictionsForMatch(stored);
        verify(topScorerService, never()).refresh(org.mockito.ArgumentMatchers.any());
    }

    @Test
    @DisplayName("Un partido terminado sin cambios y ya puntuado no se vuelve a evaluar")
    void skipsFinishedMatchesAlreadyScored() throws Exception {
        storedFinishedMatch("2", "1");
        when(matchPointsService.hasUnscoredPredictions(10L)).thenReturn(false);

        processor.process(event("post", true, "Group H", "2", "1", "Spain", "164", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        verify(matchPointsService, never()).evaluatePredictionsForMatch(any());
        verify(topScorerService, never()).refresh(org.mockito.ArgumentMatchers.any());
    }

    @Test
    @DisplayName("Refrescar la caché de equipos la sustituye entera: el mapa que ya se usaba no se vacía")
    void teamCacheRefreshReplacesTheMapAtomically() {
        when(teamRepository.findAll()).thenReturn(List.of(spain), List.of(spain, uruguay));

        Map<String, Team> inUse = eventTeams.cache();
        ReflectionTestUtils.setField(eventTeams, "lastRefresh", 0L);
        Map<String, Team> refreshed = eventTeams.cache();

        assertNotSame(inUse, refreshed);
        assertSame(spain, inUse.get("soccer-164"), "una sincronización en curso conserva sus equipos");
        assertNull(inUse.get("España"), "un equipo con id externo no se busca por su nombre");
        assertSame(uruguay, refreshed.get("soccer-212"));
        assertSame(refreshed, eventTeams.cache());
    }

    private final Competition laLiga = Competition.builder().id(4L).name("LaLiga EA Sports")
            .externalId("esp.1").formatType("LEAGUE").build();

    /** Jornada {@code number} con {@code count} partidos entre 20 equipos, uno al día desde {@code start}. */
    private List<Match> matchday(int number, int count, Instant start) {
        List<Match> matches = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            Team home = Team.builder().id((long) (100 + 2 * i)).name("L" + i).build();
            Team away = Team.builder().id((long) (101 + 2 * i)).name("V" + i).build();
            matches.add(Match.builder().id((long) (number * 100 + i)).homeTeam(home).awayTeam(away)
                    .round("Jornada " + number).matchDate(start.plus(i * 3L, ChronoUnit.HOURS)).build());
        }
        return matches;
    }

    @Test
    @DisplayName("Un partido de liga nuevo tras una jornada completa abre la siguiente")
    void newLeagueMatchAfterCompleteMatchdayStartsNextOne() {
        List<Match> existing = new ArrayList<>(matchday(11, 10, AppTime.fromLocal(LocalDateTime.of(2026, 10, 24, 14, 0))));
        existing.addAll(matchday(12, 10, AppTime.fromLocal(LocalDateTime.of(2026, 10, 30, 21, 0))));
        when(matchRepository.findByCompetitionIdAndRoundStartingWith(4L, "Jornada ")).thenReturn(existing);

        assertEquals("Jornada 13", processor.inferLeagueMatchday(laLiga, AppTime.fromLocal(LocalDateTime.of(2026, 11, 6, 21, 0))));
    }

    @Test
    @DisplayName("Un partido cercano a una jornada incompleta se queda en ella")
    void newLeagueMatchJoinsIncompleteMatchday() {
        List<Match> existing = new ArrayList<>(matchday(12, 10, AppTime.fromLocal(LocalDateTime.of(2026, 10, 30, 21, 0))));
        existing.addAll(matchday(13, 9, AppTime.fromLocal(LocalDateTime.of(2026, 11, 6, 21, 0))));
        when(matchRepository.findByCompetitionIdAndRoundStartingWith(4L, "Jornada ")).thenReturn(existing);

        assertEquals("Jornada 13", processor.inferLeagueMatchday(laLiga, AppTime.fromLocal(LocalDateTime.of(2026, 11, 8, 21, 0))));
        assertEquals("Jornada 14", processor.inferLeagueMatchday(laLiga, AppTime.fromLocal(LocalDateTime.of(2026, 11, 21, 18, 0))));
    }

    @Test
    @DisplayName("Sin numeración previa, en torneos o tras un parón de temporada no se inventa la jornada")
    void doesNotInventMatchdayNumbers() {
        Instant date = AppTime.fromLocal(LocalDateTime.of(2026, 11, 6, 21, 0));
        when(matchRepository.findByCompetitionIdAndRoundStartingWith(4L, "Jornada ")).thenReturn(List.of());
        assertNull(processor.inferLeagueMatchday(laLiga, date));
        assertNull(processor.inferLeagueMatchday(worldCup, date));

        when(matchRepository.findByCompetitionIdAndRoundStartingWith(4L, "Jornada "))
                .thenReturn(new ArrayList<>(matchday(38, 10, AppTime.fromLocal(LocalDateTime.of(2026, 5, 23, 21, 0)))));
        assertNull(processor.inferLeagueMatchday(laLiga, AppTime.fromLocal(LocalDateTime.of(2026, 8, 15, 19, 0))));
    }

    private JsonNode legEvent(String slug, int leg, String homeExtra, String awayExtra) throws Exception {
        return JSON.readTree("""
                {"id": "401", "date": "2026-03-10T20:00Z", "season": {"slug": "%s"},
                 "competitions": [{
                   "altGameNote": "UEFA Champions League, Round of 16",
                   "leg": {"value": %d}, "series": {"totalCompetitions": 2},
                   "status": {"type": {"state": "post", "completed": true}},
                   "competitors": [
                     {"homeAway": "home", "score": "1", "team": {"displayName": "Spain", "id": "164"}%s},
                     {"homeAway": "away", "score": "0", "team": {"displayName": "Uruguay", "id": "212"}%s}
                   ]
                 }]}
                """.formatted(slug, leg, homeExtra, awayExtra));
    }

    @Test
    @DisplayName("Las eliminatorias de una competición de liga guardan su ronda y la ida no decide quién pasa")
    void leagueKnockoutKeepsRoundAndFirstLegHasNoQualifier() throws Exception {
        Competition champions = Competition.builder().id(5L).externalId("uefa.champions").formatType("LEAGUE").build();
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());

        processor.process(legEvent("round-of-16", 1, ", \"winner\": true", ", \"winner\": false"), cache,
                new SyncBatch(champions));

        Match match = savedMatch();
        assertEquals("r16", match.getRound());
        assertNull(match.getWinnerTeam(), "ganar la ida no es pasar");
    }

    @Test
    @DisplayName("La vuelta marca quién pasa con advance")
    void secondLegMarksTheQualifier() throws Exception {
        Competition champions = Competition.builder().id(5L).externalId("uefa.champions").formatType("LEAGUE").build();
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());

        processor.process(legEvent("knockout-round-playoffs", 2, ", \"winner\": true",
                ", \"winner\": false, \"advance\": true"), cache, new SyncBatch(champions));

        Match match = savedMatch();
        assertEquals("playoff", match.getRound());
        assertSame(uruguay, match.getWinnerTeam());
    }

    @Test
    @DisplayName("La fase de liga de una competición de liga no guarda ronda")
    void leaguePhaseHasNoRound() throws Exception {
        Competition champions = Competition.builder().id(5L).externalId("uefa.champions").formatType("LEAGUE").build();
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        lenient().when(matchRepository.findByCompetitionIdAndRoundStartingWith(5L, "Jornada ")).thenReturn(List.of());

        processor.process(legEvent("league-phase", 1, "", ""), cache, new SyncBatch(champions));

        assertNotEquals("r16", savedMatch().getRound());
    }

    private JsonNode nflEvent(String name) throws Exception {
        try (var input = getClass().getResourceAsStream("/espn/nfl-scoreboard.json")) {
            for (JsonNode event : JSON.readTree(java.util.Objects.requireNonNull(input)).path("events")) {
                if (event.path("name").asText().equals(name)) return event;
            }
        }
        throw new IllegalArgumentException(name);
    }

    @Test
    @DisplayName("Un partido de la NFL va a su semana de ESPN y la pretemporada no se guarda")
    void nflGamesTakeTheirEspnWeekAndPreseasonIsSkipped() throws Exception {
        Competition nfl = Competition.builder().id(30L).name("NFL").externalId("nfl").formatType("LEAGUE").build();
        Team ravens = Team.builder().id(31L).name("Baltimore Ravens").externalId("33").build();
        Team jaguars = Team.builder().id(32L).name("Jacksonville Jaguars").externalId("30").build();
        Map<String, Team> nflTeams = new HashMap<>(Map.of("33", ravens, "30", jaguars));
        when(matchRepository.findByExternalId("401873037")).thenReturn(Optional.empty());
        when(matchRepository.save(any(Match.class))).thenAnswer(invocation -> invocation.getArgument(0));

        processor.process(nflEvent("Jacksonville Jaguars at Baltimore Ravens"), nflTeams, new SyncBatch(nfl));
        processor.process(nflEvent("Indianapolis Colts at Baltimore Ravens"), nflTeams, new SyncBatch(nfl));

        Match game = savedMatch();
        assertEquals("Semana 9", game.getRound());
        assertEquals(10, game.getHomeScore());
        assertEquals(33, game.getAwayScore());
        assertSame(jaguars, game.getWinnerTeam());
        verify(matchRepository, never()).findByExternalId(nflEvent("Indianapolis Colts at Baltimore Ravens").path("id").asText());
    }

    @Test
    @DisplayName("Importar el catálogo no cambia el nombre en español de un equipo que ya existe")
    void importTeamsKeepsTheLocalNameOfAnExistingTeam() throws Exception {
        when(teamRepository.findByExternalId("soccer-164")).thenReturn(Optional.of(spain));
        when(teamRepository.save(any(Team.class))).thenAnswer(inv -> inv.getArgument(0));
        JsonNode teams = JSON.readTree("""
                [{"team": {"id": "164", "displayName": "Spain", "abbreviation": "ESP",
                           "logos": [{"href": "https://example.test/esp.png"}]}}]
                """);
        Map<String, Team> imported = new HashMap<>();

        assertEquals(1, eventTeams.importAll(teams, imported, worldCup));

        assertEquals("España", spain.getName());
        assertEquals("Spain", spain.getNameEn());
        assertEquals("https://example.test/esp.png", spain.getLogoUrl());
        assertSame(spain, imported.get("soccer-164"));
        verify(competitionTeamRepository).link(2L, 1L);
    }

    @Test
    @DisplayName("Dos clubes que se llaman igual son dos equipos: el id externo los distingue")
    void importTeamsKeepsTwoClubsWithTheSameNameApart() throws Exception {
        Competition libertadores = Competition.builder().id(13L).name("Copa Libertadores")
                .externalId("conmebol.libertadores").formatType("TOURNAMENT").build();
        Team english = Team.builder().id(87L).name("Liverpool").nameEn("Liverpool").externalId("soccer-364")
                .logoUrl("https://example.test/364.png").build();
        Map<String, Team> known = new HashMap<>(Map.of("soccer-364", english));
        when(teamRepository.findByExternalId("soccer-5492")).thenReturn(Optional.empty());
        when(teamRepository.save(any(Team.class))).thenAnswer(inv -> {
            Team saved = inv.getArgument(0);
            if (saved.getId() == null) saved.setId(500L);
            return saved;
        });
        JsonNode teams = JSON.readTree("""
                [{"team": {"id": "5492", "displayName": "Liverpool", "logos": [{"href": "https://example.test/5492.png"}]}}]
                """);

        eventTeams.importAll(teams, known, libertadores);

        Team uruguayan = known.get("soccer-5492");
        assertNotSame(english, uruguayan);
        assertEquals("Liverpool", uruguayan.getName());
        assertEquals("soccer-364", english.getExternalId());
        assertEquals("https://example.test/364.png", english.getLogoUrl());
        verify(competitionTeamRepository).link(13L, 500L);
        verify(competitionTeamRepository, never()).link(13L, 87L);
    }

    @Test
    @DisplayName("Un rival con el nombre de otro club pero otro id no es ese club")
    void aCompetitorWithAKnownNameButAnotherIdIsNotThatTeam() throws Exception {
        Team english = Team.builder().id(87L).name("Liverpool").nameEn("Liverpool").externalId("soccer-364").build();
        Team placeholder = Team.builder().id(99L).name(Team.PLACEHOLDER_NAME).nameEn(Team.PLACEHOLDER_NAME_EN).build();
        cache.put("soccer-364", english);
        when(teamRepository.findByExternalId("soccer-5492")).thenReturn(Optional.empty());
        when(teamRepository.findCatalogByName(Team.PLACEHOLDER_NAME)).thenReturn(Optional.of(placeholder));
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());

        processor.process(event("pre", false, "", "", "", "Liverpool", "5492", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        assertSame(placeholder, savedMatch().getHomeTeam());
        assertEquals("soccer-364", english.getExternalId());
        verify(teamRepository, never()).save(english);
    }

    @Test
    @DisplayName("Un ascendido que aún no está en la lista de equipos nace con su partido; un hueco por decidir, no")
    void aPromotedClubIsBornWithItsFirstMatchAndAnUndecidedSlotIsNot() throws Exception {
        Competition brazil = Competition.builder().id(18L).name("Brasileirão").externalId("bra.1")
                .formatType("LEAGUE").season("2026").build();
        Team placeholder = Team.builder().id(99L).name(Team.PLACEHOLDER_NAME).nameEn(Team.PLACEHOLDER_NAME_EN).build();
        when(teamRepository.findByExternalId(any())).thenReturn(Optional.empty());
        when(teamRepository.findCatalogByName(Team.PLACEHOLDER_NAME)).thenReturn(Optional.of(placeholder));
        when(teamRepository.save(any(Team.class))).thenAnswer(inv -> {
            Team saved = inv.getArgument(0);
            saved.setId(500L);
            return saved;
        });
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        JsonNode event = JSON.readTree("""
                {"id": "401", "date": "2026-06-15T19:00Z", "competitions": [{
                   "status": {"type": {"state": "pre", "completed": false}},
                   "competitors": [
                     {"homeAway": "home", "team": {"displayName": "Fortaleza", "id": "6272", "isActive": true,
                                                   "logo": "https://example.test/6272.png"}},
                     {"homeAway": "away", "team": {"displayName": "Semifinal 1 Winner", "id": "131554", "isActive": false}}
                   ]}]}
                """);

        processor.process(event, cache, new SyncBatch(brazil));

        Match match = savedMatch();
        assertEquals("Fortaleza", match.getHomeTeam().getName());
        assertEquals("soccer-6272", match.getHomeTeam().getExternalId());
        assertEquals("https://example.test/6272.png", match.getHomeTeam().getLogoUrl());
        assertSame(placeholder, match.getAwayTeam());
        verify(competitionTeamRepository).link(18L, 500L);
    }

    @Test
    @DisplayName("Un equipo de fútbol guardado con el id sin prefijo se reconoce y recibe el id nuevo")
    void aFootballTeamSavedBeforeThePrefixIsRecognisedAndUpgraded() throws Exception {
        Team legacy = Team.builder().id(3L).name("Francia").nameEn("France").externalId("478").build();
        cache.put("478", legacy);
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());

        processor.process(event("pre", false, "Group H", "", "", "France", "478", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        assertSame(legacy, savedMatch().getHomeTeam());
        assertEquals("soccer-478", legacy.getExternalId());
        assertSame(legacy, cache.get("soccer-478"));
        verify(teamRepository).save(legacy);
        verify(teamRepository, never()).findByExternalId(anyString());
    }

    @Test
    @DisplayName("El id sin prefijo también se reconoce en la base si la caché aún no tiene al equipo")
    void aLegacyFootballIdIsAlsoFoundInTheDatabase() throws Exception {
        Team legacy = Team.builder().id(3L).name("Francia").nameEn("France").externalId("478").build();
        when(teamRepository.findByExternalId("soccer-478")).thenReturn(Optional.empty());
        when(teamRepository.findByExternalId("478")).thenReturn(Optional.of(legacy));
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());

        processor.process(event("pre", false, "Group H", "", "", "France", "478", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        assertSame(legacy, savedMatch().getHomeTeam());
        assertEquals("soccer-478", legacy.getExternalId());
        verify(teamRepository, never()).save(argThat(team -> team != legacy));
    }

    @Test
    @DisplayName("Un equipo sembrado sin id externo se reconoce por su nombre una vez y recibe su id")
    void aSeededTeamWithoutExternalIdIsAdoptedByNameOnce() throws Exception {
        Team seeded = Team.builder().id(4L).name("México").nameEn("Mexico").build();
        cache.put("México", seeded);
        cache.put("Mexico", seeded);
        when(teamRepository.findByExternalId("soccer-203")).thenReturn(Optional.empty());
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());

        processor.process(event("pre", false, "Group A", "", "", "Mexico", "203", "Uruguay", "212", "[]"),
                cache, new SyncBatch(worldCup));

        assertSame(seeded, savedMatch().getHomeTeam());
        assertEquals("México", seeded.getName());
        assertEquals("soccer-203", seeded.getExternalId());
        assertEquals("Mexico", seeded.getNameEn());
    }

    @Test
    @DisplayName("Un hueco «TBD» del calendario se queda en el comodín sin darle su id")
    void aTbdCompetitorNeverGivesItsIdToThePlaceholder() throws Exception {
        Team placeholder = Team.builder().id(99L).name(Team.PLACEHOLDER_NAME).nameEn(Team.PLACEHOLDER_NAME_EN).build();
        cache.put(Team.PLACEHOLDER_NAME, placeholder);
        cache.put(Team.PLACEHOLDER_NAME_EN, placeholder);
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        SyncBatch batch = new SyncBatch(worldCup);

        processor.process(event("pre", false, "Final", "", "", "Spain", "164", "TBD", "-2", "[]"), cache, batch);

        Match saved = savedMatch();
        assertSame(placeholder, saved.getAwayTeam());
        assertNull(placeholder.getExternalId());
        verify(teamRepository, never()).save(any());
        verify(competitionTeamRepository).link(2L, 1L);
        verify(competitionTeamRepository, never()).link(2L, 99L);
    }

    @Test
    @DisplayName("Un equipo se liga a la competición una vez, y no si ya lo estaba")
    void aTeamIsLinkedToTheCompetitionItPlaysOnlyOnce() throws Exception {
        when(competitionTeamRepository.findTeamIdsByCompetitionId(2L)).thenReturn(List.of(2L));
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        SyncBatch batch = new SyncBatch(worldCup);
        JsonNode event = event("pre", false, "Group H", "", "", "Spain", "164", "Uruguay", "212", "[]");

        processor.process(event, cache, batch);
        processor.process(event, cache, batch);

        verify(competitionTeamRepository, times(1)).findTeamIdsByCompetitionId(2L);
        verify(competitionTeamRepository, times(1)).link(2L, 1L);
        verify(competitionTeamRepository, never()).link(2L, 2L);
    }

    @Test
    @DisplayName("Un equipo que ya existe conserva su nombre aunque ESPN lo llame distinto en español")
    void importTeamsNeverRenamesAnExistingTeam() throws Exception {
        Team usa = Team.builder().id(7L).name("EEUU").nameEn("United States").externalId("soccer-660").build();
        Map<String, Team> known = new HashMap<>(Map.of("soccer-660", usa));
        when(teamRepository.save(any(Team.class))).thenAnswer(inv -> inv.getArgument(0));
        JsonNode teams = JSON.readTree("""
                [{"team": {"id": "660", "displayName": "United States", "localName": "Estados Unidos"}}]
                """);

        eventTeams.importAll(teams, known, worldCup);

        assertEquals("EEUU", usa.getName());
        assertEquals("United States", usa.getNameEn());
        assertSame(usa, known.get("soccer-660"));
    }

    @Test
    @DisplayName("Un equipo nuevo del catálogo se guarda con su nombre en español")
    void importTeamsCreatesNewTeamsWithTheirLocalName() throws Exception {
        when(teamRepository.findByExternalId("soccer-478")).thenReturn(Optional.empty());
        when(teamRepository.save(any(Team.class))).thenAnswer(inv -> inv.getArgument(0));
        JsonNode teams = JSON.readTree("""
                [{"team": {"id": "478", "displayName": "France", "localName": "Francia"}},
                 {"team": {"id": "9999", "displayName": "Newcomers"}}]
                """);
        Map<String, Team> imported = new HashMap<>();

        eventTeams.importAll(teams, imported, worldCup);

        Team france = imported.get("soccer-478");
        assertEquals("Francia", france.getName());
        assertEquals("France", france.getNameEn());
        assertEquals("soccer-478", france.getExternalId());
        assertEquals("Newcomers", imported.get("soccer-9999").getName(),
                "sin nombre en español se queda el del proveedor");
    }

    private final Competition libertadores = Competition.builder().id(6L).externalId("conmebol.libertadores")
            .formatType("TOURNAMENT").build();

    /** Partido de una eliminatoria con la serie, la vuelta y los datos de cada equipo tal como los da ESPN. */
    private JsonNode tieEvent(String slug, String series, String leg, String homeScore, String awayScore,
                              String homeExtra, String awayExtra) throws Exception {
        return JSON.readTree("""
                {"id": "401", "date": "2026-09-15T23:00Z", "season": {"slug": "%s"},
                 "competitions": [{
                   %s "series": %s,
                   "status": {"type": {"state": "post", "completed": true}},
                   "competitors": [
                     {"homeAway": "home", "score": "%s", "team": {"displayName": "Spain", "id": "164"}%s},
                     {"homeAway": "away", "score": "%s", "team": {"displayName": "Uruguay", "id": "212"}%s}
                   ]
                 }]}
                """.formatted(slug, leg, series, homeScore, homeExtra, awayScore, awayExtra));
    }

    private Match processTie(Competition competition, JsonNode event) {
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.empty());
        processor.process(event, cache, new SyncBatch(competition));
        return savedMatch();
    }

    @Test
    @DisplayName("Sin advance pasa quien gana el global, aunque pierda la vuelta (Libertadores)")
    void withoutAdvanceTheAggregateDecides() throws Exception {
        Match match = processTie(libertadores, tieEvent("quarterfinals",
                "{\"totalCompetitions\": 2, \"completed\": true}", "\"leg\": {\"value\": 2},", "2", "1",
                ", \"winner\": true, \"aggregateScore\": 2.0", ", \"winner\": false, \"aggregateScore\": 3.0"));

        assertEquals("qf", match.getRound());
        assertSame(uruguay, match.getWinnerTeam(), "ganar la vuelta 2-1 no es pasar si el global es 2-3");
    }

    @Test
    @DisplayName("Con la vuelta empatada pasa quien gana el global, aunque ninguno sea winner (Liga MX)")
    void aDrawnSecondLegStillHasAQualifier() throws Exception {
        Match match = processTie(libertadores, tieEvent("apertura---quarterfinals",
                "{\"totalCompetitions\": 2, \"completed\": true}", "\"leg\": {\"value\": 2},", "2", "2",
                ", \"winner\": false, \"aggregateScore\": 2.0", ", \"winner\": false, \"aggregateScore\": 4.0"));

        assertSame(uruguay, match.getWinnerTeam());
    }

    @Test
    @DisplayName("Con el global empatado pasa quien gana los penaltis")
    void aTiedAggregateGoesToPenalties() throws Exception {
        Match match = processTie(libertadores, tieEvent("round-of-16",
                "{\"totalCompetitions\": 2, \"completed\": true}", "\"leg\": {\"value\": 2},", "1", "1",
                ", \"winner\": false, \"aggregateScore\": 1.0, \"shootoutScore\": 4",
                ", \"winner\": true, \"aggregateScore\": 1.0, \"shootoutScore\": 5"));

        assertSame(uruguay, match.getWinnerTeam());
    }

    @Test
    @DisplayName("Con el global empatado y sin penaltis no se fía del ganador del partido")
    void aTiedAggregateWithoutPenaltiesHasNoQualifierYet() throws Exception {
        Match match = processTie(libertadores, tieEvent("apertura---semifinals",
                "{\"totalCompetitions\": 2, \"completed\": true}", "\"leg\": {\"value\": 2},", "1", "0",
                ", \"winner\": true, \"aggregateScore\": 1.0", ", \"winner\": false, \"aggregateScore\": 1.0"));

        assertNull(match.getWinnerTeam(), "pasa el mejor clasificado: se sabrá al verlo en la ronda siguiente");
    }

    @Test
    @DisplayName("En una serie al mejor de 3 solo el partido que la cierra marca quién pasa (MLS)")
    void onlyTheGameThatClosesASeriesHasAQualifier() throws Exception {
        Competition mls = Competition.builder().id(7L).externalId("usa.1").formatType("LEAGUE").build();
        JsonNode firstGame = tieEvent("eastern-conference-playoffs---round-one",
                "{\"totalCompetitions\": 3, \"completed\": false}", "", "2", "0",
                ", \"winner\": true", ", \"winner\": false");

        Match first = processTie(mls, firstGame);
        assertEquals("r16", first.getRound());
        assertNull(first.getWinnerTeam(), "ir 1-0 en la serie no es pasar");

        reset(matchRepository);
        Match closing = processTie(mls, tieEvent("eastern-conference-playoffs---round-one",
                "{\"totalCompetitions\": 3, \"completed\": true}", "", "1", "0",
                ", \"winner\": true", ", \"winner\": false"));
        assertSame(spain, closing.getWinnerTeam());
    }

    @Test
    @DisplayName("Los playoffs de la MLS y la Liga MX y las fases previas de la Libertadores llevan su ronda")
    void mapsPhasedPlayoffSlugs() {
        assertEquals("playoff", EventRounds.fromSlug("western-conference-playoffs---wild-card"));
        assertEquals("r16", EventRounds.fromSlug("eastern-conference-playoffs---round-one"));
        assertEquals("qf", EventRounds.fromSlug("eastern-conference-playoffs---semifinals"));
        assertEquals("sf", EventRounds.fromSlug("western-conference-playoffs---final"));
        assertEquals("final", EventRounds.fromSlug("mls-cup"));
        assertEquals("qf", EventRounds.fromSlug("apertura---quarterfinals"));
        assertEquals("sf", EventRounds.fromSlug("clausura---semifinals"));
        assertEquals("final", EventRounds.fromSlug("apertura---finals"));
        assertEquals("playoff", EventRounds.fromSlug("apertura---play-in"));
        assertEquals("qualifying", EventRounds.fromSlug("second-stage"));
        assertEquals("playoff", EventRounds.fromSlug("apertura---something-new"));
        assertNull(EventRounds.fromSlug("torneo-apertura"));
    }

    @Test
    @DisplayName("Una importación da ganador al cruce sin él cuando uno de los dos juega la ronda siguiente")
    void anImportResolvesQualifiersFromTheNextRound() {
        Team third = Team.builder().id(3L).name("Toluca").build();
        Instant date = Instant.parse("2026-12-07T02:00:00Z");
        Match decider = Match.builder().id(10L).externalId("sf2").round("sf").homeTeam(spain).awayTeam(uruguay)
                .matchDate(date).finished(true).homeScore(1).awayScore(1).build();
        Match finalMatch = Match.builder().id(11L).externalId("f1").round("final").homeTeam(third).awayTeam(spain)
                .matchDate(date.plus(4, ChronoUnit.DAYS)).finished(false).build();
        when(matchRepository.findByCompetitionId(6L)).thenReturn(List.of(decider, finalMatch));
        SyncBatch batch = new SyncBatch(libertadores, true);

        processor.resolveQualifiers(batch);

        assertSame(spain, decider.getWinnerTeam());
        verify(matchRepository).save(decider);
        assertTrue(batch.resultsChanged());
    }

    @Test
    @DisplayName("Una sincronización sin cambios en eliminatorias no consulta los cruces")
    void aSyncWithoutKnockoutChangesDoesNotLookForQualifiers() {
        processor.resolveQualifiers(new SyncBatch(libertadores));

        verify(matchRepository, never()).findByCompetitionId(any());
    }

    @Test
    @DisplayName("Un partido en juego antes de su hora que se cancela recuerda que empezó; uno sin empezar, no")
    void cancellingRemembersAnEarlyStart() throws Exception {
        Instant kickoff = Instant.now().plus(10, ChronoUnit.MINUTES).truncatedTo(ChronoUnit.MINUTES);
        Match live = Match.builder().id(5L).externalId("401").competition(worldCup).homeTeam(spain).awayTeam(uruguay)
                .matchDate(kickoff).status(MatchStatusNormalized.LIVE).build();
        Match pending = Match.builder().id(6L).externalId("401").competition(worldCup).homeTeam(spain).awayTeam(uruguay)
                .matchDate(kickoff).status(MatchStatusNormalized.SCHEDULED).build();
        when(matchRepository.findByExternalId("401")).thenReturn(Optional.of(live), Optional.of(pending));
        var event = event("pre", false, "Group H", "0", "0", "Spain", "164", "Uruguay", "212", "[]");
        ((tools.jackson.databind.node.ObjectNode) event).put("date", kickoff.toString());
        ((tools.jackson.databind.node.ObjectNode) event.path("competitions").get(0).path("status").path("type"))
                .put("name", "STATUS_CANCELED");

        processor.process(event, cache, new SyncBatch(worldCup));
        processor.process(event, cache, new SyncBatch(worldCup));

        assertEquals(kickoff, live.getMatchDate());
        assertEquals(1, live.dateChanges().size());
        assertEquals(live.dateChanges().get(0).changedAt(), live.dateChanges().get(0).date());
        assertEquals(List.of(), pending.dateChanges());
    }
}
