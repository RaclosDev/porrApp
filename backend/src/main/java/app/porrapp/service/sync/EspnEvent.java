package app.porrapp.service.sync;

import app.porrapp.model.Competition;
import app.porrapp.model.GroupTiebreak;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Sport;
import app.porrapp.model.Team;
import app.porrapp.model.TeamExternalIds;
import app.porrapp.sports.NflSchedule;
import lombok.extern.slf4j.Slf4j;
import tools.jackson.databind.JsonNode;

import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Lectura de un evento del marcador de ESPN: estado, marcador, quién pasa, ronda, fecha y fair play. */
@Slf4j
final class EspnEvent {

    private EspnEvent() {
    }

    record MatchStatus(MatchStatusNormalized normalized, boolean finished, String displayClock) {
        boolean live() { return normalized.isLive(); }
    }

    /**
     * Rival de un evento: {@code espnId} es el id externo con el que se guarda el equipo (con el prefijo de
     * su deporte) y {@code providerId} el que usa el proveedor dentro del propio evento.
     */
    record Competitor(JsonNode node, String nameEn, String espnId, String providerId) {
    }

    record MatchMetadata(String groupName, String round) {
    }

    record Scores(Integer home, Integer away, Team winner) {
    }

    /** Fecha del evento en hora peninsular española, o null si no se puede interpretar. */
    static Instant parseDate(String isoDate) {
        if (isoDate == null) return null;
        try {
            return ZonedDateTime.parse(isoDate).toInstant();
        } catch (DateTimeParseException e) {
            log.debug("Fecha no interpretable '{}': {}", isoDate, e.getMessage());
            return null;
        }
    }

    /** La NBA y la NFL se juegan por cuartos: su reloj en directo lleva el cuarto. */
    static boolean playsQuarters(Competition competition) {
        if (competition == null || competition.getOwnerLeague() != null) return false;
        Sport sport = Sport.ofExternalId(competition.getExternalId());
        return sport == Sport.BASKETBALL || sport == Sport.AMERICAN_FOOTBALL;
    }

    static MatchStatus parseStatus(JsonNode competition, boolean quarters) {
        JsonNode type = competition.path("status").path("type");
        String name = type.path("name").asText("").toUpperCase(Locale.ROOT).replace("STATUS_", "");
        MatchStatusNormalized normalized = switch (name) {
            case "CANCELED", "CANCELLED" -> MatchStatusNormalized.CANCELLED;
            case "POSTPONED" -> MatchStatusNormalized.POSTPONED;
            case "SUSPENDED" -> MatchStatusNormalized.SUSPENDED;
            case "ABANDONED" -> MatchStatusNormalized.ABANDONED;
            case "HALFTIME" -> MatchStatusNormalized.PAUSED;
            default -> MatchStatusNormalized.fromExternal(type.path("state").asText(""),
                    type.path("completed").asBoolean(false));
        };
        return new MatchStatus(normalized, normalized == MatchStatusNormalized.FINISHED,
                MatchClock.of(competition, normalized, quarters));
    }

    static Competitor findCompetitor(JsonNode competitors, String homeAway, Competition competition) {
        for (JsonNode node : competitors) {
            if (homeAway.equals(node.path("homeAway").asText())) {
                String name = node.path("team").path("displayName").asText(null);
                String providerId = node.path("team").path("id").asText(null);
                String id = TeamExternalIds.of(competition, providerId);
                return name != null && id != null ? new Competitor(node, name, id, providerId) : null;
            }
        }
        return null;
    }

    /**
     * El partido decide el cruce: es partido único o el que cierra la serie. ESPN marca la serie como
     * completada en ese partido; si no lo dice, decide la vuelta (el último partido de la serie). En una serie
     * al mejor de 3 (playoffs de la MLS) los partidos no traen número: solo {@code completed} dice cuál la cierra.
     */
    static boolean decidesTie(JsonNode competition) {
        JsonNode series = competition.path("series");
        int total = series.path("totalCompetitions").asInt(1);
        if (total <= 1) return true;
        if (series.has("completed")) return series.path("completed").asBoolean(false);
        return competition.path("leg").path("value").asInt(total) >= total;
    }

    /**
     * Quién pasa la eliminatoria según el partido que la decide, cuando no trae {@code advance}: primero los
     * penaltis, luego el global. Con el global empatado y sin penaltis (en la Liga MX pasa el mejor
     * clasificado) no se fía del {@code winner}, que es quien ganó ese partido: queda sin ganador hasta que
     * uno de los dos aparezca en la ronda siguiente ({@link KnockoutQualifiers}). Sin global (partido único o
     * serie) vale el {@code winner} del partido.
     *
     * @return 1 si pasa el local, -1 si pasa el visitante, 0 si no se sabe
     */
    static int tieQualifier(JsonNode home, JsonNode away) {
        int shootout = compare(home.path("shootoutScore"), away.path("shootoutScore"));
        if (shootout != 0) return shootout;
        if (home.path("aggregateScore").isNumber() && away.path("aggregateScore").isNumber()) {
            return compare(home.path("aggregateScore"), away.path("aggregateScore"));
        }
        boolean homeWins = home.path("winner").asBoolean(false);
        boolean awayWins = away.path("winner").asBoolean(false);
        return homeWins == awayWins ? 0 : homeWins ? 1 : -1;
    }

    /** Compara dos marcadores numéricos (global o penaltis); 0 si falta alguno o empatan. */
    private static int compare(JsonNode home, JsonNode away) {
        if (!home.isNumber() || !away.isNumber()) return 0;
        return Integer.signum(Double.compare(home.asDouble(), away.asDouble()));
    }

    static Scores parseScores(JsonNode competition, Competitor home, Competitor away, Team homeTeam, Team awayTeam,
                               MatchStatus status) {
        if (!status.live() && !status.finished() || home == null || away == null) {
            return new Scores(null, null, null);
        }
        Integer homeScore = null;
        Integer awayScore = null;
        try {
            homeScore = Integer.parseInt(home.node().path("score").asText(""));
            awayScore = Integer.parseInt(away.node().path("score").asText(""));
        } catch (NumberFormatException ignored) {
            // Marcador aún no disponible.
        }
        // En la ida de un cruce a doble partido "winner" es quien gana ese partido, no quien pasa: el
        // ganador del cruce lo marca "advance" en el partido que lo decide o, si no viene (Libertadores,
        // Liga MX), los penaltis o el global de ese partido.
        boolean advance = home.node().has("advance") || away.node().has("advance");
        int qualifier;
        if (advance) {
            boolean homeWins = home.node().path("advance").asBoolean(false);
            boolean awayWins = away.node().path("advance").asBoolean(false);
            qualifier = homeWins == awayWins ? 0 : homeWins ? 1 : -1;
        } else {
            qualifier = decidesTie(competition) ? tieQualifier(home.node(), away.node()) : 0;
        }
        Team winner = qualifier > 0 ? homeTeam : qualifier < 0 ? awayTeam : null;
        return new Scores(homeScore, awayScore, winner);
    }

    /** Grupo y ronda según el deporte: la velada en la UFC, la semana en la NFL y la NBA, y el resto por ESPN. */
    static MatchMetadata metadata(JsonNode event, JsonNode competition, JsonNode fight, Competition comp) {
        // Una pelea de la UFC va en la ronda de su velada y lleva sus datos de pelea aparte.
        if (fight != null) return new MatchMetadata(null, fight.path("eventName").asText(null));
        if (comp != null && NflSchedule.isNfl(comp.getExternalId())) {
            return new MatchMetadata(null, NflSchedule.roundLabel(event));
        }
        // La temporada regular de la NBA llega con su semana oficial («Semana 3»).
        if (event.path("roundLabel").isString()) return new MatchMetadata(null, event.path("roundLabel").asText());
        return parseMetadata(competition, event.path("season").path("slug").asText(""), comp);
    }

    /**
     * Grupo y ronda del evento. La ronda sale del {@code season.slug} de ESPN y, si no lo trae,
     * de sus notas ("3rd-Place Match" se lee igual que "3rd place match"). Las ligas no tienen ronda.
     */
    private static MatchMetadata parseMetadata(JsonNode competition, String seasonSlug, Competition comp) {
        String altNote = competition.path("altGameNote").asText("");
        String note = (altNote + " " + competition.path("notes")).toLowerCase().replace('-', ' ');

        String group = null;
        if (altNote.contains("Group ")) {
            group = altNote.substring(altNote.indexOf("Group ") + 6).trim();
            if (group.length() > 2) group = group.substring(0, 1);
            group = group.toUpperCase();
        }
        String round = EventRounds.fromSlug(seasonSlug);
        if (comp != null && "LEAGUE".equalsIgnoreCase(comp.getFormatType())) {
            // La fase de liga va por jornadas; las eliminatorias que la siguen (Champions…) guardan su ronda.
            return new MatchMetadata(group, EventRounds.isKnockout(round) || EventRounds.isGroupPhase(round) ? round : null);
        }

        if (round != null) {
            return new MatchMetadata(group, round);
        }
        if (group != null || note.contains("group ") || note.contains("grupo ")) {
            round = "group";
        } else if (note.contains("round of 32") || note.contains("16avo") || note.contains("dieciseis")) {
            round = "r32";
        } else if (note.contains("round of 16") || note.contains("octav")) {
            round = "r16";
        } else if (note.contains("quarter") || note.contains("cuart") || note.contains("qf")) {
            round = "qf";
        } else if (note.contains("semi") || note.contains("sf")) {
            round = "sf";
        } else if (note.contains("third place") || note.contains("3rd place") || note.contains("tercer puesto") || note.contains("3er puesto")) {
            round = "third";
        } else if (note.contains("final") && !note.contains("quarter") && !note.contains("octav") && !note.contains("third") && !note.contains("tercer")) {
            round = "final";
        } else {
            round = "group";
        }
        return new MatchMetadata(group, round);
    }

    /**
     * Puntos de fair play (desempate de grupos) de cada equipo: amarilla -1, segunda amarilla -2 adicional
     * y roja directa lo que diga el reglamento del torneo (-4 la FIFA, -3 la UEFA).
     */
    static int[] fairPlayPoints(JsonNode competition, Competitor home, Competitor away, GroupTiebreak tiebreak) {
        int[] points = {0, 0};
        JsonNode details = competition.path("details");
        if (!details.isArray()) return points;

        String homeEspnId = home != null ? home.providerId() : null;
        String awayEspnId = away != null ? away.providerId() : null;
        Set<String> booked = new HashSet<>();
        for (JsonNode detail : details) {
            boolean yellow = detail.path("yellowCard").asBoolean(false);
            boolean red = detail.path("redCard").asBoolean(false);
            if (!yellow && !red) continue;

            JsonNode athletes = detail.path("athletesInvolved");
            String playerId = athletes.isArray() && !athletes.isEmpty() ? athletes.get(0).path("id").asText(null) : null;
            int penalty = red ? tiebreak.directRedCard() : (playerId != null && !booked.add(playerId) ? -2 : -1);

            String teamId = detail.path("team").path("id").asText(null);
            if (teamId != null && teamId.equals(homeEspnId)) {
                points[0] += penalty;
            } else if (teamId != null && teamId.equals(awayEspnId)) {
                points[1] += penalty;
            }
        }
        return points;
    }
}
