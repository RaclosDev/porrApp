package app.porrapp.model;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

import java.util.Arrays;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;

/** Guarda las fases de una liga de temporada completa como «STANDINGS,KNOCKOUTS»; null si no es de temporada. */
@Converter
public class SeasonPhasesConverter implements AttributeConverter<Set<SeasonPhase>, String> {

    @Override
    public String convertToDatabaseColumn(Set<SeasonPhase> phases) {
        if (phases == null || phases.isEmpty()) return null;
        return EnumSet.copyOf(phases).stream().map(Enum::name).collect(Collectors.joining(","));
    }

    @Override
    public Set<SeasonPhase> convertToEntityAttribute(String value) {
        if (value == null || value.isBlank()) return EnumSet.noneOf(SeasonPhase.class);
        return SeasonPhase.parse(Arrays.asList(value.split(",")));
    }
}
