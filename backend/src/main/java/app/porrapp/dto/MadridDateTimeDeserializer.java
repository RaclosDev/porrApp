package app.porrapp.dto;

import app.porrapp.util.AppTime;
import tools.jackson.core.JsonParser;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.TemporalAccessor;

/**
 * Fecha escrita a mano en un formulario. La web manda el instante ({@code 2027-01-10T02:00:00Z}); sin desfase
 * ({@code 2027-01-10T03:00}), que es lo que mandaba antes, se entiende como hora de Madrid.
 */
public final class MadridDateTimeDeserializer extends ValueDeserializer<Instant> {

    @Override
    public Instant deserialize(JsonParser parser, DeserializationContext context) {
        String text = parser.getValueAsString();
        if (text == null || text.isBlank()) return null;
        try {
            TemporalAccessor date = DateTimeFormatter.ISO_DATE_TIME.parseBest(text.trim(), OffsetDateTime::from, LocalDateTime::from);
            return date instanceof OffsetDateTime moment ? moment.toInstant() : AppTime.fromLocal((LocalDateTime) date);
        } catch (DateTimeParseException e) {
            return (Instant) context.handleWeirdStringValue(Instant.class, text, "fecha no válida");
        }
    }
}
