package app.porrapp.service.league;

import app.porrapp.model.PoolFormat;
import app.porrapp.model.Sport;

/**
 * Datos para crear una liga: o una competición existente ({@code competitionId}) o una nueva
 * personalizada ({@code customCompetitionName}).
 *
 * @param customSport  deporte de la competición personalizada; null si no se indica o no es personalizada
 * @param pichichi     si la liga puntúa al máximo goleador; sin indicarlo, solo en el cuadro de un torneo con
 *                     grupos (las personalizadas nunca)
 * @param timeZone     zona horaria de quien la crea; null (o una que no se conoce) es la de Madrid
 * @param creationKey  clave de idempotencia: repetir la creación con la misma devuelve la misma liga
 */
public record NewLeague(String name, String adminEmail, Long competitionId, PoolFormat poolFormat,
                        Boolean pichichi, String customCompetitionName, String creationKey, Sport customSport,
                        java.util.Set<app.porrapp.model.SeasonPhase> seasonPhases, String timeZone) {

    /** Sin fases es un conjunto vacío: dos peticiones iguales dan la misma liga nueva. */
    public NewLeague {
        seasonPhases = seasonPhases == null ? java.util.Set.of() : java.util.Set.copyOf(seasonPhases);
    }

    public NewLeague(String name, String adminEmail, Long competitionId, PoolFormat poolFormat,
                     Boolean pichichi, String customCompetitionName, String creationKey, Sport customSport) {
        this(name, adminEmail, competitionId, poolFormat, pichichi, customCompetitionName, creationKey, customSport,
                null, null);
    }

    public NewLeague(String name, String adminEmail, Long competitionId, PoolFormat poolFormat,
                     Boolean pichichi, String customCompetitionName, String creationKey) {
        this(name, adminEmail, competitionId, poolFormat, pichichi, customCompetitionName, creationKey, null);
    }

    /** Liga sobre una competición existente, con goleador y sin clave de idempotencia. */
    public static NewLeague of(String name, String adminEmail, Long competitionId, PoolFormat poolFormat) {
        return new NewLeague(name, adminEmail, competitionId, poolFormat, null, null, null);
    }

    /** Liga con una competición personalizada nueva. */
    public static NewLeague custom(String name, String adminEmail, String competitionName, PoolFormat poolFormat) {
        return new NewLeague(name, adminEmail, null, poolFormat, null, competitionName, null);
    }

    public NewLeague withPichichi(boolean value) {
        return new NewLeague(name, adminEmail, competitionId, poolFormat, value, customCompetitionName, creationKey,
                customSport, seasonPhases, timeZone);
    }

    public NewLeague withCreationKey(String key) {
        return new NewLeague(name, adminEmail, competitionId, poolFormat, pichichi, customCompetitionName, key,
                customSport, seasonPhases, timeZone);
    }

    public NewLeague withCustomSport(Sport sport) {
        return new NewLeague(name, adminEmail, competitionId, poolFormat, pichichi, customCompetitionName,
                creationKey, sport, seasonPhases, timeZone);
    }

    /** Fases de una liga de temporada completa ({@link PoolFormat#SEASON}). */
    public NewLeague withSeasonPhases(java.util.Set<app.porrapp.model.SeasonPhase> phases) {
        return new NewLeague(name, adminEmail, competitionId, poolFormat, pichichi, customCompetitionName,
                creationKey, customSport, phases, timeZone);
    }

    public NewLeague withTimeZone(String zone) {
        return new NewLeague(name, adminEmail, competitionId, poolFormat, pichichi, customCompetitionName,
                creationKey, customSport, seasonPhases, zone);
    }

    /** Sobre una competición nueva, propia de la liga. */
    boolean isCustom() {
        return customCompetitionName != null && !customCompetitionName.isBlank();
    }

    boolean countsScorers() {
        return pichichi == null || pichichi;
    }
}
