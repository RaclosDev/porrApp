package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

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
}
