package app.porrapp.model;

import java.util.Arrays;
import java.util.EnumSet;
import java.util.Objects;
import java.util.Set;

/** Fase que juega una liga de temporada completa ({@link PoolFormat#SEASON}). */
public enum SeasonPhase {
    /** Zonas en las que acaba cada equipo de la fase regular; se cierra al empezar su primer partido. */
    STANDINGS,
    /** Jornadas de la fase regular, partido a partido. */
    MATCHDAYS,
    /** Quién pasa cada eliminatoria, ronda a ronda. */
    KNOCKOUTS;

    /** La fase con ese nombre, o null. */
    public static SeasonPhase of(String value) {
        if (value == null || value.isBlank()) return null;
        return Arrays.stream(values()).filter(phase -> phase.name().equalsIgnoreCase(value.trim())).findFirst()
                .orElse(null);
    }

    /** Las fases reconocidas de una lista de nombres, sin repetir; vacío si no hay ninguna. */
    public static Set<SeasonPhase> parse(java.util.Collection<String> values) {
        EnumSet<SeasonPhase> phases = EnumSet.noneOf(SeasonPhase.class);
        if (values != null) values.stream().map(SeasonPhase::of).filter(Objects::nonNull).forEach(phases::add);
        return phases;
    }
}
