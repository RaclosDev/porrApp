package app.porrapp.model;

/**
 * Formato o modalidad de juego para una porra (PoolFormat).
 * Define qué partes del torneo pronostica cada participante.
 */
public enum PoolFormat {
    /** Pronóstico completo: fase de grupos y todo el árbol de eliminatorias. */
    FULL_BRACKET,
    /** Pronóstico parcial: solo eliminatorias (Octavos/Dieciseisavos en adelante). */
    KNOCKOUTS_ONLY,
    /** Jornada a jornada: 1X2 y marcador de cada partido. */
    MATCH_DAY,
    /**
     * Superviviente: en cada jornada se elige un equipo que gane, sin repetir equipo en toda la
     * temporada; si no gana (empate o derrota), quien lo eligió queda eliminado.
     */
    SURVIVOR,
    /**
     * Fórmula 1, Gran Premio a Gran Premio: podio, pole y vuelta rápida. Cada Gran Premio se cierra al
     * empezar la clasificación, que decide la pole.
     */
    GRAND_PRIX,
    /**
     * Temporada completa de una competición con fase regular y eliminatorias (Champions…): en una sola liga,
     * las zonas en las que acaba cada equipo de la fase regular, sus jornadas si la liga las incluye y quién
     * pasa cada eliminatoria. Qué fases juega la liga lo dice {@link Edition#getSeasonPhases()}.
     */
    SEASON;

    /** Se juega partido a partido sobre el calendario (jornadas), no sobre un cuadro. */
    public boolean isMatchBased() {
        return this == MATCH_DAY || this == SURVIVOR;
    }

    /** Se juega carrera a carrera (Fórmula 1), con su propia predicción y puntuación. */
    public static boolean isRaceBased(PoolFormat format) {
        return format == GRAND_PRIX;
    }

    /**
     * Admite predicciones partido a partido (1X2 y marcador, o el equipo de superviviente): las ligas por
     * jornadas y las de temporada completa, que pueden incluir las jornadas de su fase regular. No es lo mismo
     * que {@link #isMatchBased()}: una temporada completa también tiene cuadro.
     */
    public boolean takesMatchPredictions() {
        return isMatchBased() || this == SEASON;
    }

    /** Si el formato de una edición admite predicciones por partido; sin formato, no. */
    public static boolean takesMatchPredictions(PoolFormat format) {
        return format != null && format.takesMatchPredictions();
    }

    /** Si el formato de una edición se juega partido a partido; sin formato, no. */
    public static boolean isMatchBased(PoolFormat format) {
        return format != null && format.isMatchBased();
    }

    /** El formato con ese nombre; null si falta o no existe (no se elige ninguno por defecto). */
    public static PoolFormat fromString(String val) {
        if (val == null || val.isBlank()) {
            return null;
        }
        for (PoolFormat format : values()) {
            if (format.name().equalsIgnoreCase(val.trim())) {
                return format;
            }
        }
        return null;
    }
}
