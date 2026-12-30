package app.porrapp.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class ShortTournamentTest {

    @ParameterizedTest(name = "{0} de {1} jugado el {2} es {3}")
    @DisplayName("El torneo sale de la fase y lleva el año en que se juega")
    @CsvSource({
            // México y Centroamérica: la temporada cruza el año.
            "torneo-apertura, 2026, 2026-07-17T01:00:00Z, Apertura 2026",
            "torneo-clausura, 2026, 2027-01-09T01:00:00Z, Clausura 2027",
            "clausura---quarterfinals, 2026, 2027-05-12T01:00:00Z, Clausura 2027",
            // Una final del Apertura que se va a enero sigue siendo del Apertura.
            "apertura---finals, 2025, 2026-01-03T01:00:00Z, Apertura 2025",
            // Sudamérica: los dos en el mismo año.
            "torneo-apertura, 2026, 2026-01-22T22:00:00Z, Apertura 2026",
            "torneo-clausura, 2026, 2026-07-22T22:00:00Z, Clausura 2026",
            "torneo-apertura-2026, 2026, 2026-02-01T22:00:00Z, Apertura 2026",
            "clausura-2026---7th-seed-game, 2025, 2026-05-01T22:00:00Z, Clausura 2026",
            "torneo-intermedio, 2026, 2026-06-01T22:00:00Z, Intermedio 2026",
    })
    void theTournamentOfAnEvent(String slug, int season, Instant date, String expected) {
        assertThat(ShortTournament.ofEvent(slug, season, date).label()).isEqualTo(expected);
    }

    @Test
    @DisplayName("Una liga de temporada única y la final del año no son de ningún torneo")
    void otherPhasesHaveNoTournament() {
        Instant date = Instant.parse("2026-09-01T18:00:00Z");
        assertThat(ShortTournament.ofEvent("regular-season", 2026, date)).isNull();
        assertThat(ShortTournament.ofEvent("2026-27-laliga", 2026, date)).isNull();
        assertThat(ShortTournament.ofEvent("final", 2026, date)).isNull();
        assertThat(ShortTournament.ofEvent(null, 2026, date)).isNull();
        assertThat(ShortTournament.ofEvent("torneo-apertura", 2026, null)).isNull();
    }

    @Test
    @DisplayName("Se lee de la temporada guardada, que en las demás ligas no es un torneo")
    void readsTheStoredSeason() {
        assertThat(ShortTournament.ofSeason("Clausura 2027")).isEqualTo(new ShortTournament("Clausura", 2027));
        assertThat(ShortTournament.ofSeason("2026/27")).isNull();
        assertThat(ShortTournament.ofSeason("2026")).isNull();
        assertThat(ShortTournament.ofSeason(null)).isNull();
        assertThat(Competition.builder().season("Clausura 2027").build().seasonStartYear()).isEqualTo(2027);
        assertThat(Competition.builder().season("2026/27").build().seasonStartYear()).isEqualTo(2026);
    }

    @Test
    @DisplayName("Solo la fase regular da la tabla; los goleadores valen en cualquier fase de su torneo")
    void phasesOfTheProvider() {
        Instant january = Instant.parse("2027-01-10T08:00:00Z");
        ShortTournament clausura = new ShortTournament("Clausura", 2027);
        assertThat(ShortTournament.ofRegularPhase("2026 Torneo Clausura", 2026, january)).isEqualTo(clausura);
        assertThat(ShortTournament.ofRegularPhase("Torneo Clausura", 2026, january)).isEqualTo(clausura);
        assertThat(ShortTournament.ofRegularPhase("Clausura - Quarterfinals", 2026, january)).isNull();
        assertThat(ShortTournament.ofRegularPhase(null, 2026, january)).isNull();

        assertThat(clausura.couldBe("Clausura - Finals")).isTrue();
        assertThat(clausura.couldBe("Torneo Clausura")).isTrue();
        assertThat(clausura.couldBe("Apertura - Finals")).isFalse();
        assertThat(clausura.couldBe(null)).isTrue();
    }
}
