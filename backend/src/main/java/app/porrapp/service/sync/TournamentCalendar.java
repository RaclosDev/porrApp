package app.porrapp.service.sync;

import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.ShortTournament;
import tools.jackson.databind.JsonNode;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Los torneos cortos (Apertura, Clausura…) que hay en el calendario descargado de una liga y cuál toca seguir. El
 * proveedor los da en una sola temporada, así que el cambio de uno a otro se deduce de sus partidos.
 */
final class TournamentCalendar {

    /** Tras la final se deja un margen por si el proveedor corrige el resultado. */
    private static final Duration AFTER_FINAL = Duration.ofDays(2);
    /**
     * Sin final que lo cierre (el líder es campeón, o las eliminatorias aún no están publicadas): más que el mayor
     * descanso entre la fase regular y las eliminatorias, que en Argentina es de doce días.
     */
    private static final Duration WITHOUT_FINAL = Duration.ofDays(21);
    /** A punto de empezar el siguiente ya no se espera más. */
    private static final Duration BEFORE_NEXT = Duration.ofDays(3);

    /** Partidos de un torneo tal como los da el proveedor. */
    private static final class Played {
        private final Set<String> eventIds = new HashSet<>();
        private Instant first;
        private Instant last;
        private Instant finalPlayed;
        private boolean pending;
    }

    /**
     * Torneo que hay que seguir.
     *
     * @param eventIds sus partidos en el proveedor, para llevarse los que ya estuvieran guardados
     */
    record Current(CompetitionSeasonService.Season season, Set<String> eventIds) {
    }

    private TournamentCalendar() {
    }

    /** Si el partido es de otro torneo que el que sigue la competición. Sin nombre de torneo, es del que se juega. */
    static boolean isFromAnother(JsonNode event, String season) {
        ShortTournament followed = ShortTournament.ofSeason(season);
        if (followed == null) return false;
        ShortTournament own = tournament(event);
        return own != null && !own.equals(followed);
    }

    private static ShortTournament tournament(JsonNode event) {
        JsonNode season = event.path("season");
        return ShortTournament.ofEvent(season.path("slug").asText(null), season.path("year").asInt(0),
                EspnEvent.parseDate(event.path("date").asText(null)));
    }

    /**
     * El torneo que toca seguir: el que ya sigue la competición mientras no se haya cerrado y, si no, el primero
     * abierto. Null si la liga no se juega por torneos cortos.
     *
     * @param season    temporada que tiene la competición
     * @param seasonEnd cuándo acaba la temporada del proveedor, o null
     */
    static Current current(Collection<JsonNode> events, String season, Instant seasonEnd, Instant now) {
        Map<ShortTournament, Played> tournaments = new HashMap<>();
        List<JsonNode> unnamed = new ArrayList<>();
        for (JsonNode event : events) {
            ShortTournament own = tournament(event);
            if (own != null) add(tournaments.computeIfAbsent(own, key -> new Played()), event);
            else unnamed.add(event);
        }
        if (tournaments.isEmpty()) return null;
        List<Map.Entry<ShortTournament, Played>> ordered = new ArrayList<>(tournaments.entrySet());
        ordered.sort(Comparator.comparing(entry -> entry.getValue().first));
        // Las finales del año no llevan nombre de torneo: cierran el que se jugaba.
        for (JsonNode event : unnamed) {
            Instant date = EspnEvent.parseDate(event.path("date").asText(null));
            if (date == null) continue;
            ordered.stream().filter(entry -> !entry.getValue().first.isAfter(date))
                    .reduce((earlier, later) -> later).ifPresent(entry -> add(entry.getValue(), event));
        }

        ShortTournament followed = ShortTournament.ofSeason(season);
        int index = 0;
        for (int i = 0; i < ordered.size(); i++) {
            if (ordered.get(i).getKey().equals(followed)) index = i;
        }
        while (index < ordered.size() - 1 && isOver(ordered.get(index).getValue(), ordered.get(index + 1).getValue(), now)) index++;

        Played played = ordered.get(index).getValue();
        Instant next = index < ordered.size() - 1 ? ordered.get(index + 1).getValue().first : seasonEnd;
        Instant end = next != null && next.isAfter(played.last) ? next : played.last.plus(Duration.ofDays(1));
        return new Current(new CompetitionSeasonService.Season(ordered.get(index).getKey().label(), played.first, end),
                Set.copyOf(played.eventIds));
    }

    private static boolean isOver(Played tournament, Played next, Instant now) {
        if (tournament.pending) return false;
        return tournament.finalPlayed != null && tournament.finalPlayed.plus(AFTER_FINAL).isBefore(now)
                || tournament.last.plus(WITHOUT_FINAL).isBefore(now)
                || next.first.minus(BEFORE_NEXT).isBefore(now);
    }

    private static void add(Played tournament, JsonNode event) {
        Instant date = EspnEvent.parseDate(event.path("date").asText(null));
        if (date == null) return;
        tournament.eventIds.add(event.path("id").asText());
        if (tournament.first == null || date.isBefore(tournament.first)) tournament.first = date;
        if (tournament.last == null || date.isAfter(tournament.last)) tournament.last = date;
        EspnEvent.MatchStatus status = EspnEvent.parseStatus(event.path("competitions").path(0), false);
        if (!status.finished() && status.normalized() != MatchStatusNormalized.POSTPONED
                && status.normalized() != MatchStatusNormalized.CANCELLED
                && status.normalized() != MatchStatusNormalized.ABANDONED) {
            tournament.pending = true;
        }
        String round = EventRounds.fromSlug(event.path("season").path("slug").asText(""));
        if (status.finished() && ("final".equals(round) || EventRounds.GRAND_FINAL.equals(round))
                && (tournament.finalPlayed == null || date.isAfter(tournament.finalPlayed))) {
            tournament.finalPlayed = date;
        }
    }
}
