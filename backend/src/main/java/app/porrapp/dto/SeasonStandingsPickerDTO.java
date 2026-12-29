package app.porrapp.dto;

import java.time.Instant;
import java.util.List;

/**
 * Lo que necesita la pantalla de la predicción de zonas de una liga de temporada completa: cada tabla con sus
 * equipos y las zonas que se eligen (con sus plazas), la zona que se deduce y cuándo se cierra.
 *
 * @param lockAt cierre: el primer partido de la fase regular con el margen de la liga; null si aún no hay partidos
 * @param locked ya está cerrada
 */
public record SeasonStandingsPickerDTO(Instant lockAt, boolean locked, List<Table> tables) {

    /**
     * Una tabla de la fase regular.
     *
     * @param key         clave de la tabla en la predicción; vacía si la competición tiene una sola
     * @param title       nombre visible de la tabla («Grupo A»); null si no lo tiene
     * @param teams       sus equipos, en el orden de la clasificación actual
     * @param zones       zonas que se eligen, de arriba abajo
     * @param deducedZone la última zona, que se deduce con el resto; null si el formato no tiene
     */
    public record Table(String key, String title, List<Team> teams, List<Zone> zones, Zone deducedZone) {}

    /** @param finalZone zona en la que acabó; null mientras no termina la fase regular */
    public record Team(Long id, String name, String shortName, String logo, int rank, String finalZone) {}

    /** Zona con sus plazas en esta tabla. */
    public record Zone(String key, String label, String tone, int places) {}
}
