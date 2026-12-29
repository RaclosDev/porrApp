package app.porrapp.model;

import app.porrapp.dto.PredictionDataDTO;
import jakarta.persistence.PersistenceException;
import org.junit.jupiter.api.Test;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PredictionDataConverterTest {

    @Test
    void wrapsSerializationFailureAsPersistenceErrorWithoutExposingItsDetails() throws Exception {
        ObjectMapper mapper = mock(ObjectMapper.class);
        JacksonException technicalFailure = mock(JacksonException.class);
        when(mapper.writeValueAsString(any(PredictionDataDTO.class))).thenThrow(technicalFailure);
        PredictionDataConverter converter = new PredictionDataConverter(mapper);

        PersistenceException error = assertThrows(PersistenceException.class,
                () -> converter.convertToDatabaseColumn(new PredictionDataDTO()));

        assertEquals("Error interno al guardar la predicción", error.getMessage());
        assertSame(technicalFailure, error.getCause());
    }

    @Test
    void whatWasSavedWithNullPartsIsReadAsEmpty() {
        PredictionDataDTO data = new PredictionDataConverter().convertToEntityAttribute("""
                {"user":"Ana","customRounds":[["Betis",null],null],"customSeriesGames":[null,[4]],"r16":[null],
                 "groups":{"A":null,"B":["Betis"]},"standings":{"x":null,"y":{"top":null,"low":[1,null]}}}""");

        assertEquals(List.of(Arrays.asList("Betis", null), List.of()), data.getCustomRounds());
        assertEquals(List.of(List.of(), List.of(4)), data.getCustomSeriesGames());
        assertEquals(List.of(List.of()), data.getR16());
        assertEquals(Map.of("B", List.of("Betis")), data.getGroups());
        assertEquals(Map.of("x", Map.of(), "y", Map.of("top", List.of(), "low", List.of(1L))), data.getStandings());
    }
}
