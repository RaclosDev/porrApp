package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/** Caso 43: el mismo cuadro a la vista en dos dispositivos. */
class KnockoutMergeTest {

    private static PredictionDataDTO data(List<List<String>> rounds, String champion) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(rounds);
        data.setChampion(champion);
        return data;
    }

    @Test
    @DisplayName("El cruce que cambió el otro se queda y el que ha tocado este, también")
    void keepsWhatTheOtherDeviceChanged() {
        PredictionDataDTO saved = data(List.of(Arrays.asList("Rayo", "Dépor")), null);
        PredictionDataDTO incoming = data(List.of(Arrays.asList("Betis", null)), null);
        incoming.setKnownRounds(List.of(Arrays.asList("Rayo", null)));

        KnockoutMerge.keepOthers(saved, incoming, 1);

        assertEquals(List.of(List.of("Betis", "Dépor")), incoming.getCustomRounds());
        assertNull(incoming.getCustomSeriesGames());
    }

    @Test
    @DisplayName("Rondas que este no conocía, con su final y su campeón")
    void addsRoundsAndTheChampion() {
        PredictionDataDTO saved = data(List.of(Arrays.asList("Rayo", null), List.of("Rayo")), "Rayo");
        PredictionDataDTO incoming = data(List.of(), null);
        incoming.setKnownRounds(List.of());

        KnockoutMerge.keepOthers(saved, incoming, 1);

        assertEquals(List.of(Arrays.asList("Rayo", null), List.of("Rayo")), incoming.getCustomRounds());
        assertEquals("Rayo", incoming.getChampion());
    }

    @Test
    @DisplayName("Quitar una elección propia la quita, y la que quitó el otro no vuelve")
    void removalsCountToo() {
        PredictionDataDTO saved = data(List.of(Arrays.asList(null, "Dépor")), null);
        PredictionDataDTO incoming = data(List.of(Arrays.asList("Rayo", null)), null);
        incoming.setKnownRounds(List.of(Arrays.asList("Rayo", "Dépor")));

        KnockoutMerge.keepOthers(saved, incoming, 1);

        assertEquals(List.of(), incoming.getCustomRounds());
    }

    private static PredictionDataDTO bracket(String... rounds) {
        List<List<String>> picks = Arrays.stream(rounds).map(row -> List.of(row.split(" "))).toList();
        return data(picks, picks.getLast().getFirst());
    }

    @Test
    @DisplayName("Cuadro propio: cada uno cambia un lado y quedan los dos cambios, con el campeón del otro")
    void ownBracketKeepsBothSides() {
        PredictionDataDTO saved = bracket("B C E G", "B E", "B");
        PredictionDataDTO incoming = bracket("A C E H", "A H", "A");
        incoming.setKnownRounds(bracket("A C E G", "A E", "A").getCustomRounds());

        KnockoutMerge.keepOthersInBracket(saved, incoming);

        assertEquals(bracket("B C E H", "B H", "B").getCustomRounds(), incoming.getCustomRounds());
        assertEquals("B", incoming.getChampion());
    }

    @Test
    @DisplayName("Cuadro propio: si no encajan, en esa rama vale lo que llega y el cuadro sigue siendo posible")
    void ownBracketStaysConsistent() {
        PredictionDataDTO saved = bracket("B C E H", "C E", "E");
        PredictionDataDTO incoming = bracket("A C E G", "A E", "A");
        incoming.setKnownRounds(bracket("A C E G", "C E", "C").getCustomRounds());

        KnockoutMerge.keepOthersInBracket(saved, incoming);

        assertEquals(bracket("A C E H", "A E", "A").getCustomRounds(), incoming.getCustomRounds());
        assertEquals("A", incoming.getChampion());
    }

    @Test
    @DisplayName("Cuadro propio: con otros cruces no se mezcla nada")
    void ownBracketWithOtherTies() {
        PredictionDataDTO saved = bracket("B C", "B");
        PredictionDataDTO incoming = bracket("A C E G", "A E", "A");
        incoming.setKnownRounds(List.of());

        KnockoutMerge.keepOthersInBracket(saved, incoming);

        assertEquals(bracket("A C E G", "A E", "A").getCustomRounds(), incoming.getCustomRounds());
    }

    @Test
    @DisplayName("Cuadro propio: el grupo que ordenó el otro se queda")
    void ownBracketKeepsGroups() {
        PredictionDataDTO saved = data(List.of(), null);
        saved.setGroups(Map.of("A", List.of("2", "1"), "B", List.of("3", "4")));
        PredictionDataDTO incoming = data(List.of(), null);
        incoming.setGroups(Map.of("A", List.of("1", "2"), "B", List.of("4", "3")));
        incoming.setKnownGroups(Map.of("A", List.of("1", "2"), "B", List.of("3", "4")));

        KnockoutMerge.keepOthersInBracket(saved, incoming);

        assertEquals(Map.of("A", List.of("2", "1"), "B", List.of("4", "3")), incoming.getGroups());
    }

    private static Map<String, Map<String, List<Long>>> zones(List<Long> top, List<Long> playoff) {
        return Map.of("", Map.of("top", top, "playoff", playoff));
    }

    @Test
    @DisplayName("Zonas: equipo a equipo, sin pasarse de plazas")
    void zonesTeamByTeam() {
        PredictionDataDTO saved = data(null, null);
        saved.setStandings(zones(List.of(1L, 5L), List.of(2L)));
        PredictionDataDTO incoming = data(null, null);
        incoming.setStandings(zones(List.of(1L, 4L), List.of(2L, 3L)));
        incoming.setKnownStandings(zones(List.of(1L), List.of(2L, 3L)));

        KnockoutMerge.keepOtherZones(saved, incoming, (table, zone) -> 3);
        assertEquals(zones(List.of(1L, 4L, 5L), List.of(2L)), incoming.getStandings());

        incoming.setStandings(zones(List.of(1L, 4L), List.of(2L, 3L)));
        KnockoutMerge.keepOtherZones(saved, incoming, (table, zone) -> 2);
        assertEquals(zones(List.of(1L, 4L), List.of(2L)), incoming.getStandings());
    }
}
