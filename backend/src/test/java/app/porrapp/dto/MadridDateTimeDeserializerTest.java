package app.porrapp.dto;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class MadridDateTimeDeserializerTest {
    private final ObjectMapper mapper = new ObjectMapper();

    private Instant read(String date) {
        return mapper.readValue("{\"homeTeamId\": 1, \"matchDate\": %s}".formatted(date), CustomMatchRequest.class).matchDate();
    }

    @ParameterizedTest
    @CsvSource({
            "2027-01-10T02:00:00.000Z, 2027-01-10T02:00:00Z",
            "2027-01-10T03:00:00+01:00, 2027-01-10T02:00:00Z",
            // La web de antes: sin desfase, hora de Madrid.
            "2027-01-10T03:00, 2027-01-10T02:00:00Z",
            "2026-07-10T03:00:00, 2026-07-10T01:00:00Z",
            // La hora que se repite en España al cambiar a la de invierno: con el instante no hay duda.
            "2026-10-25T01:30:00Z, 2026-10-25T01:30:00Z"})
    void readsInstantsAndOldMadridDates(String date, Instant expected) {
        assertEquals(expected, read('"' + date + '"'));
    }

    @Test
    void withoutADateThereIsNone() {
        assertNull(read("null"));
        assertNull(read("\"\""));
        assertThrows(JacksonException.class, () -> read("\"mañana\""));
    }
}
