package app.porrapp.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class SeasonFormatTest {

    @Test
    @DisplayName("La fase de liga de la Champions: 1-8 octavos, 9-24 playoff, 25-36 fuera")
    void championsLeaguePhase() {
        SeasonFormat format = SeasonFormat.of("uefa.champions", 2026);

        assertTrue(format.phased());
        assertEquals(8, format.games());
        assertEquals("direct", format.zoneOf(8, 36).key());
        assertEquals("playoff", format.zoneOf(9, 36).key());
        assertEquals("playoff", format.zoneOf(24, 36).key());
        assertEquals("out", format.zoneOf(25, 36).key());
        assertNull(format.zoneOf(0, 36));
        assertTrue(format.allowsSeasonPool());
        assertEquals(List.of("direct", "playoff"), format.pickedZones().stream().map(SeasonFormat.Zone::key).toList());
        assertEquals("out", format.lastZone().key());
        assertEquals(16, SeasonFormat.places(format.zones().get(1), 36));
        assertFalse(SeasonFormat.of("nba.regular", 2026).allowsSeasonPool(), "la NBA llega en E4b");
    }

    @Test
    @DisplayName("Los puestos negativos cuentan desde el final de la tabla")
    void negativePositionsCountFromTheBottom() {
        SeasonFormat laLiga = SeasonFormat.of("esp.1", 2026);

        assertFalse(laLiga.phased(), "una liga sin eliminatorias no se congela ni se predice por zonas");
        assertEquals("relegation", laLiga.zoneOf(18, 20).key());
        assertNull(laLiga.zoneOf(17, 20), "la zona media no tiene nombre");
        assertEquals("relegation", SeasonFormat.of("ger.1", 2026).zoneOf(17, 18).key());
        assertEquals("relegationPlayoff", SeasonFormat.of("ger.1", 2026).zoneOf(16, 18).key());
    }

    @Test
    @DisplayName("Vale la versión del formato de la temporada: la MLS cambia en 2027 y la Liga MX quita el play-in en 2026")
    void versionsFollowTheSeason() {
        assertEquals(34, SeasonFormat.of("usa.1", 2026).games());
        assertEquals(14, SeasonFormat.of("usa.1", 2027).games());
        assertEquals("playoff", SeasonFormat.of("mex.1", 2025).zoneOf(8, 18).key());
        assertEquals("direct", SeasonFormat.of("mex.1", 2026).zoneOf(8, 18).key());
        assertEquals(14, SeasonFormat.of("usa.1", null).games(), "sin temporada, la más reciente");
        assertEquals(34, SeasonFormat.of("usa.1", 1990).games(), "antes de la primera, la primera");
    }

    @Test
    @DisplayName("La temporada regular de la NBA juega sus eliminatorias en la competición de los playoffs")
    void nbaKnockoutsLiveInThePlayoffs() {
        SeasonFormat nba = SeasonFormat.of(Competition.builder().externalId("nba.regular").season("2026/27").build());

        assertEquals("nba", nba.knockoutCompetition());
        assertEquals("playin", nba.zoneOf(10, 15).key());
        assertTrue(SeasonFormat.phasedExternalIds().containsAll(List.of("uefa.champions", "nba.regular", "usa.1")));
        assertFalse(SeasonFormat.phasedExternalIds().contains("esp.1"));
    }

    @Test
    @DisplayName("Sin formato: competiciones personalizadas o que no lo tienen")
    void withoutFormat() {
        assertNull(SeasonFormat.of(Competition.builder().externalId("esp.copa_del_rey").build()));
        assertNull(SeasonFormat.of(Competition.builder().externalId("uefa.champions")
                .ownerLeague(League.builder().id(1L).build()).build()));
    }

    @Test
    @DisplayName("Un formato con zonas que se pisan no arranca")
    void overlappingZonesAreRejected() {
        SeasonFormat broken = new SeasonFormat(2026, 8, List.of(
                new SeasonFormat.Zone("a", "A", 1, 10, SeasonFormat.Tone.top),
                new SeasonFormat.Zone("b", "B", 10, 20, SeasonFormat.Tone.bottom)), null, null);
        SeasonFormat duplicated = new SeasonFormat(2026, 8, List.of(
                new SeasonFormat.Zone("a", "A", 1, 10, SeasonFormat.Tone.top),
                new SeasonFormat.Zone("a", "B", 11, 20, SeasonFormat.Tone.bottom)), null, null);

        assertThrows(IllegalStateException.class, () -> broken.check("x"));
        assertThrows(IllegalStateException.class, () -> duplicated.check("x"));
    }
}
