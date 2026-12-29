package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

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
    @DisplayName("Cuadro propio: si no encaja la final, solo se repone el camino de ese equipo")
    void ownBracketOnlyRestoresTheClashingPath() {
        PredictionDataDTO saved = bracket("A D F G", "A F", "A");
        PredictionDataDTO incoming = bracket("A C E G", "A E", "E");
        incoming.setKnownRounds(bracket("A C E G", "A E", "A").getCustomRounds());

        KnockoutMerge.keepOthersInBracket(saved, incoming);

        assertEquals(bracket("A D E G", "A E", "E").getCustomRounds(), incoming.getCustomRounds());
        assertEquals("E", incoming.getChampion());
    }

    @Test
    @DisplayName("Cuadro propio, al azar: siempre posible, con lo de este móvil, y lo del otro solo cede si choca")
    void ownBracketAtRandom() {
        java.util.Random random = new java.util.Random(43);
        for (int run = 0; run < 20_000; run++) {
            int ties = 2 + random.nextInt(7);
            List<List<String>> base = randomBracket(random, ties, null);
            List<List<String>> theirs = randomBracket(random, ties, base);
            List<List<String>> mine = randomBracket(random, ties, base);
            PredictionDataDTO incoming = data(mine, mine.getLast().getFirst());
            incoming.setKnownRounds(base);

            KnockoutMerge.keepOthersInBracket(data(theirs, theirs.getLast().getFirst()), incoming);

            List<List<String>> merged = incoming.getCustomRounds();
            String detail = base + " otro " + theirs + " este " + mine + " queda " + merged;
            assertEquals(merged.getLast().getFirst(), incoming.getChampion(), detail);
            for (int round = 0; round < merged.size(); round++) {
                for (int tie = 0; tie < merged.get(round).size(); tie++) {
                    String pick = merged.get(round).get(tie);
                    assertTrue(entrants(merged, ties, round, tie).contains(pick), detail);
                    String here = mine.get(round).get(tie);
                    if (!here.equals(base.get(round).get(tie))) {
                        assertEquals(here, pick, detail);
                        continue;
                    }
                    String other = theirs.get(round).get(tie);
                    boolean climbs = round + 1 < merged.size() && merged.get(round + 1).get(tie / 2).equals(pick);
                    assertTrue(pick.equals(other) || climbs || !entrants(merged, ties, round, tie).contains(other), detail);
                }
            }
        }
    }

    /** Los que juegan un cruce; en la primera ronda, «cruce.0» y «cruce.1», con un descanso si son impares. */
    private static List<String> entrants(List<List<String>> rounds, int ties, int round, int tie) {
        if (round == 0) return ties % 2 == 1 && tie == ties - 1 ? List.of(tie + ".0") : List.of(tie + ".0", tie + ".1");
        List<String> before = rounds.get(round - 1);
        return before.subList(tie * 2, Math.min(tie * 2 + 2, before.size()));
    }

    /** Un cuadro posible; con {@code near}, parecido a ese. */
    private static List<List<String>> randomBracket(java.util.Random random, int ties, List<List<String>> near) {
        List<List<String>> rounds = new java.util.ArrayList<>();
        for (int count = ties, round = 0; ; count = (count + 1) / 2, round++) {
            List<String> row = new java.util.ArrayList<>();
            for (int tie = 0; tie < count; tie++) {
                List<String> teams = entrants(rounds, ties, round, tie);
                String same = near == null || random.nextInt(4) == 0 ? null : near.get(round).get(tie);
                row.add(same != null && teams.contains(same) ? same : teams.get(random.nextInt(teams.size())));
            }
            rounds.add(row);
            if (count == 1) return rounds;
        }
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

    @Test
    @DisplayName("Una web antigua que envía un cruce sin haber cargado los demás no los borra")
    void looseTieFromAnOldWebKeepsTheRest() {
        PredictionDataDTO saved = data(List.of(List.of("Rayo", "Getafe", "Elche")), null);
        PredictionDataDTO incoming = data(List.of(Arrays.asList(null, "Celta", null)), null);
        incoming.setKnownRounds(List.of(List.of("Rayo", "Getafe", "Elche")));

        KnockoutMerge.keepOthersInDraw(saved, incoming, 3);

        assertEquals(List.of(List.of("Rayo", "Celta", "Elche")), incoming.getCustomRounds());
    }

    @Test
    @DisplayName("Quitar elecciones a propósito las quita: una a una, todas, o casi todas con la web de ahora")
    void meantRemovalsStay() {
        PredictionDataDTO saved = data(List.of(List.of("Rayo", "Getafe", "Elche")), null);
        List<List<String>> known = saved.getCustomRounds();

        PredictionDataDTO some = data(List.of(Arrays.asList("Rayo", null, null)), null);
        some.setKnownRounds(known);
        KnockoutMerge.keepOthersInDraw(saved, some, 3);
        assertEquals(List.of(Arrays.asList("Rayo", null, null)), some.getCustomRounds());

        PredictionDataDTO none = data(List.of(), null);
        none.setKnownRounds(known);
        KnockoutMerge.keepOthersInDraw(saved, none, 3);
        assertEquals(List.of(), none.getCustomRounds());

        PredictionDataDTO meant = data(List.of(Arrays.asList(null, "Celta", null)), null);
        meant.setKnownRounds(known);
        meant.setRemovalsMeant(true);
        KnockoutMerge.keepOthersInDraw(saved, meant, 3);
        assertEquals(List.of(Arrays.asList(null, "Celta", null)), meant.getCustomRounds());
    }
}
