package app.porrapp.service.prediction;

import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.SeasonPhasesConverter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.EnumSet;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

/** Qué juega cada fase de una liga de temporada completa. */
class SeasonPoolFormatTest {

    private static Edition season(SeasonPhase... phases) {
        Competition champions = Competition.builder().id(20L).externalId("uefa.champions").season("2026/27")
                .formatType("TOURNAMENT").build();
        return Edition.builder().competition(champions).poolFormat(PoolFormat.SEASON)
                .seasonPhases(phases.length == 0 ? EnumSet.noneOf(SeasonPhase.class) : EnumSet.copyOf(List.of(phases)))
                .build();
    }

    private static Match match(String round) {
        return Match.builder().id(1L).round(round).build();
    }

    @Test
    @DisplayName("Las jornadas son los partidos de la fase regular; las eliminatorias van al cuadro")
    void matchdaysAreTheRegularPhase() {
        Edition withMatchdays = season(SeasonPhase.MATCHDAYS, SeasonPhase.KNOCKOUTS);

        assertTrue(MatchSelectionService.seasonMatchday(withMatchdays, match("Jornada 3")));
        assertTrue(MatchSelectionService.seasonMatchday(withMatchdays, match(null)));
        assertFalse(MatchSelectionService.seasonMatchday(withMatchdays, match("r16")));
        assertFalse(MatchSelectionService.seasonMatchday(withMatchdays, match("playoff")));
        assertFalse(MatchSelectionService.seasonMatchday(season(SeasonPhase.KNOCKOUTS), match("Jornada 3")),
                "sin jornadas no se predice ningún partido");
        assertTrue(MatchSelectionService.seasonMatchday(
                Edition.builder().poolFormat(PoolFormat.MATCH_DAY).build(), match("r16")), "el resto, siempre");
        assertTrue(MatchSelectionService.selects(withMatchdays));
    }

    @Test
    @DisplayName("Admite predicciones por partido y solo tiene cuadro si juega las eliminatorias")
    void bracketOnlyWithKnockouts() {
        assertTrue(PoolFormat.takesMatchPredictions(PoolFormat.SEASON));
        assertFalse(PoolFormat.isMatchBased(PoolFormat.SEASON));
        assertFalse(PoolFormat.takesMatchPredictions(PoolFormat.FULL_BRACKET));

        assertTrue(PredictableBracket.applies(season(SeasonPhase.KNOCKOUTS)));
        assertFalse(PredictableBracket.applies(season(SeasonPhase.STANDINGS, SeasonPhase.MATCHDAYS)));
        assertTrue(season(SeasonPhase.STANDINGS).playsPhase(SeasonPhase.STANDINGS));
        assertFalse(Edition.builder().poolFormat(PoolFormat.KNOCKOUTS_ONLY)
                .seasonPhases(EnumSet.of(SeasonPhase.STANDINGS)).build().playsPhase(SeasonPhase.STANDINGS));
    }

    @Test
    @DisplayName("Las fases se leen sin distinguir mayúsculas, sin repetir y se guardan en orden fijo")
    void phasesRoundTrip() {
        assertEquals(EnumSet.of(SeasonPhase.STANDINGS, SeasonPhase.KNOCKOUTS),
                SeasonPhase.parse(List.of("knockouts", " STANDINGS ", "otra", "Knockouts")));
        assertEquals(EnumSet.noneOf(SeasonPhase.class), SeasonPhase.parse(null));

        SeasonPhasesConverter converter = new SeasonPhasesConverter();
        assertEquals("STANDINGS,KNOCKOUTS",
                converter.convertToDatabaseColumn(Set.of(SeasonPhase.KNOCKOUTS, SeasonPhase.STANDINGS)));
        assertNull(converter.convertToDatabaseColumn(Set.of()));
        assertEquals(EnumSet.allOf(SeasonPhase.class),
                converter.convertToEntityAttribute("STANDINGS,MATCHDAYS,KNOCKOUTS"));
        assertTrue(converter.convertToEntityAttribute(null).isEmpty());
    }
}
