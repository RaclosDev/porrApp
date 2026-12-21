package app.porrapp.service.formulaone;

import app.porrapp.model.MatchStatusNormalized;
import tools.jackson.databind.JsonNode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Un Gran Premio tal como lo da ESPN, con las sesiones que interesan.
 *
 * @param qualifying null si ESPN no trae la clasificación
 * @param sprint     si el fin de semana tiene carrera al esprint
 */
record GrandPrixEvent(String id, String name, JsonNode circuit, JsonNode qualifying, JsonNode race, boolean sprint) {

    /** El evento leído; null si no trae un id válido o la carrera. */
    static GrandPrixEvent of(JsonNode event) {
        JsonNode qualifying = null;
        JsonNode race = null;
        boolean sprint = false;
        for (JsonNode session : event.path("competitions")) {
            String type = session.path("type").path("abbreviation").asText("");
            if ("Qual".equalsIgnoreCase(type)) qualifying = session;
            else if ("Race".equalsIgnoreCase(type)) race = session;
            else if ("SR".equalsIgnoreCase(type)) sprint = true;
        }
        String id = event.path("id").asText("");
        if (!id.matches("\\d{1,20}") || race == null) return null;
        return new GrandPrixEvent(id, GrandPrixNames.spanish(event.path("name").asText(null)), event.path("circuit"),
                qualifying, race, sprint);
    }

    Instant raceAt() {
        return instant(race.path("date").asText(null));
    }

    /** Cuándo se cierran las predicciones: al empezar la clasificación o, si no se sabe, la carrera. */
    Instant lockAt() {
        Instant qualifyingAt = qualifying == null ? null : instant(qualifying.path("date").asText(null));
        return qualifyingAt != null ? qualifyingAt : raceAt();
    }

    boolean qualifyingCompleted() {
        return qualifying != null && completed(qualifying);
    }

    /** Pilotos inscritos: los de la carrera si ya están, si no los de la clasificación. */
    JsonNode entrants() {
        JsonNode entrants = race.path("competitors");
        return entrants.isArray() && !entrants.isEmpty() || qualifying == null ? entrants : qualifying.path("competitors");
    }

    MatchStatusNormalized status() {
        JsonNode raceStatus = race.path("status").path("type");
        String name = raceStatus.path("name").asText("");
        if (name.contains("CANCEL")) return MatchStatusNormalized.CANCELLED;
        if (name.contains("POSTPONED")) return MatchStatusNormalized.POSTPONED;
        if (completed(race)) return MatchStatusNormalized.FINISHED;
        if ("in".equals(raceStatus.path("state").asText())) return MatchStatusNormalized.LIVE;
        if (qualifying != null) {
            String state = qualifying.path("status").path("type").path("state").asText("");
            // El fin de semana ya ha empezado a decidirse: la predicción está cerrada.
            if ("in".equals(state) || "post".equals(state)) return MatchStatusNormalized.LIVE;
        }
        return MatchStatusNormalized.SCHEDULED;
    }

    /** Competidores con orden, del primero al último (los que aún no lo tienen, al final). */
    static List<JsonNode> ordered(JsonNode competitors) {
        List<JsonNode> list = new ArrayList<>();
        if (competitors != null && competitors.isArray()) competitors.forEach(list::add);
        list.sort(Comparator.comparingInt(c -> c.path("order").asInt(Integer.MAX_VALUE)));
        return list;
    }

    private static boolean completed(JsonNode session) {
        JsonNode type = session.path("status").path("type");
        return type.path("completed").asBoolean(false) && "post".equals(type.path("state").asText());
    }

    private static Instant instant(String iso) {
        if (iso == null || iso.isBlank()) return null;
        try {
            // ESPN da "2026-11-08T17:00Z", sin segundos.
            return Instant.parse(iso.length() == 17 ? iso.replace("Z", ":00Z") : iso);
        } catch (RuntimeException error) {
            return null;
        }
    }
}
