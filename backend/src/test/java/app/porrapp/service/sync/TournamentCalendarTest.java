package app.porrapp.service.sync;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import static org.assertj.core.api.Assertions.assertThat;

/** Cambio del Apertura al Clausura con el calendario real de la Liga MX 2026-27. */
class TournamentCalendarTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Instant SEASON_END = Instant.parse("2027-06-01T03:59:00Z");
    private static final Instant AFTER_THE_FINAL = Instant.parse("2026-12-30T05:00:00Z");

    static List<JsonNode> ligaMx() throws Exception {
        try (var input = TournamentCalendarTest.class.getResourceAsStream("/espn/mex-2026-27.json")) {
            List<JsonNode> events = new ArrayList<>();
            JSON.readTree(Objects.requireNonNull(input).readAllBytes()).forEach(events::add);
            return events;
        }
    }

    private static JsonNode event(String id, String slug, String date, boolean finished) {
        return JSON.readTree("""
                {"id": "%s", "date": "%s", "season": {"year": 2026, "slug": "%s"},
                 "competitions": [{"status": {"type": {"name": "%s", "state": "%s", "completed": %s}}}]}"""
                .formatted(id, date, slug, finished ? "STATUS_FULL_TIME" : "STATUS_SCHEDULED",
                        finished ? "post" : "pre", finished));
    }

    @Test
    @DisplayName("Jugada la final del Apertura, toca el Clausura, con sus 153 partidos y su propio inicio")
    void theClausuraFollowsTheFinalOfTheApertura() throws Exception {
        for (String stored : new String[]{"Apertura 2026", null}) {
            var current = TournamentCalendar.current(ligaMx(), stored, SEASON_END, AFTER_THE_FINAL);

            assertThat(current.season()).isEqualTo(new CompetitionSeasonService.Season("Clausura 2027",
                    Instant.parse("2027-01-09T01:00:00Z"), SEASON_END));
            assertThat(current.eventIds()).hasSize(153);
        }
    }

    @Test
    @DisplayName("Nunca vuelve del Clausura al Apertura")
    void neverGoesBack() throws Exception {
        assertThat(TournamentCalendar.current(ligaMx(), "Clausura 2027", SEASON_END, AFTER_THE_FINAL).season().label())
                .isEqualTo("Clausura 2027");
    }

    @Test
    @DisplayName("Con la final recién jugada o la vuelta por jugar, sigue el Apertura")
    void theAperturaStaysUntilItsFinalIsSettled() throws Exception {
        assertThat(TournamentCalendar.current(ligaMx(), "Apertura 2026", SEASON_END,
                Instant.parse("2026-12-14T09:00:00Z")).season().label()).isEqualTo("Apertura 2026");

        List<JsonNode> beforeTheFinal = ligaMx();
        beforeTheFinal.forEach(match -> {
            if (match.path("date").asText().equals("2026-12-14T02:07Z")) {
                ObjectNode type = (ObjectNode) match.path("competitions").path(0).path("status").path("type");
                type.put("name", "STATUS_SCHEDULED").put("state", "pre").put("completed", false);
            }
        });
        assertThat(TournamentCalendar.current(beforeTheFinal, "Apertura 2026", SEASON_END,
                Instant.parse("2026-12-13T09:00:00Z")).season().label()).isEqualTo("Apertura 2026");
    }

    @Test
    @DisplayName("Entre la fase regular y una liguilla sin publicar no se cierra el torneo")
    void aBreakBeforeThePlayoffsDoesNotCloseTheTournament() {
        List<JsonNode> events = List.of(event("1", "torneo-apertura", "2026-05-03T20:00Z", true),
                event("2", "torneo-clausura", "2026-07-24T20:00Z", false));

        assertThat(TournamentCalendar.current(events, "Apertura 2026", null, Instant.parse("2026-05-15T05:00:00Z"))
                .season().label()).isEqualTo("Apertura 2026");
        // Sin liguilla tres semanas después, el campeón salió de la tabla.
        assertThat(TournamentCalendar.current(events, "Apertura 2026", null, Instant.parse("2026-05-25T05:00:00Z"))
                .season().label()).isEqualTo("Clausura 2026");
    }

    @Test
    @DisplayName("Las finales del año, sin nombre de torneo, se juegan con el último")
    void unnamedFinalsBelongToTheLastTournament() {
        List<JsonNode> events = List.of(event("1", "torneo-apertura", "2026-02-01T20:00Z", true),
                event("2", "torneo-clausura", "2026-11-24T20:00Z", true),
                event("3", "final", "2026-12-06T20:00Z", false));

        assertThat(TournamentCalendar.current(events, "Clausura 2026", null, Instant.parse("2026-11-30T05:00:00Z"))
                .eventIds()).containsExactlyInAnyOrder("2", "3");
        assertThat(TournamentCalendar.isFromAnother(events.get(2), "Clausura 2026")).isFalse();
    }

    @Test
    @DisplayName("Una liga de temporada única no tiene torneos y ninguno de sus partidos se descarta")
    void leaguesWithoutTournaments() {
        JsonNode laLiga = event("1", "2026-27-laliga", "2026-08-15T17:30Z", true);
        assertThat(TournamentCalendar.current(List.of(laLiga), "2026/27", SEASON_END, AFTER_THE_FINAL)).isNull();
        assertThat(TournamentCalendar.isFromAnother(laLiga, "2026/27")).isFalse();
        assertThat(TournamentCalendar.isFromAnother(laLiga, null)).isFalse();
    }

    @Test
    @DisplayName("El partido de otro torneo no es de la competición")
    void matchesOfAnotherTournament() {
        JsonNode clausura = event("1", "torneo-clausura", "2027-01-09T01:00Z", false);
        assertThat(TournamentCalendar.isFromAnother(clausura, "Apertura 2026")).isTrue();
        assertThat(TournamentCalendar.isFromAnother(clausura, "Clausura 2027")).isFalse();
        assertThat(TournamentCalendar.isFromAnother(clausura, "2026/27")).isFalse();
    }
}
