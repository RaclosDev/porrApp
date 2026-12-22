package app.porrapp.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LeagueStandingDTO {
    /**
     * Grupo, conferencia o fase de la fila («Grupo A», «Fase suiza»…) cuando la competición tiene varias
     * tablas; null si tiene una sola. Las filas de un mismo grupo van juntas y el puesto es dentro del grupo.
     */
    private String group;
    private int rank;
    private String teamName;
    /** Nombre corto del equipo para pantallas estrechas («Bills», «76ers»); null si el proveedor no lo da. */
    private String teamShortName;
    private String teamLogo;
    /** Puesto en su conferencia para los playoffs de la NFL (1-7 entran); null en el resto de competiciones. */
    private Integer playoffSeed;
    private int points;
    private int gamesPlayed;
    private int wins;
    private int ties;
    private int losses;
    private int goalDiff;
    private int goalsFor;
    private int goalsAgainst;
    /** División del equipo dentro de su conferencia (NBA: «Atlántico»…); null en las demás competiciones. */
    private String division;
    /** Racha actual (NBA: «V3», «D1»); null si la competición no la da. */
    private String streak;
    /** Equipo del catálogo, casado por su id en el proveedor; null si no se conoce. */
    private Long teamId;
    /**
     * Zona en la que acabaría el equipo con este puesto (octavos, playoff, descenso…), según el formato de
     * temporada de la competición ({@code SeasonFormat}); null si el puesto no cae en ninguna o no tiene formato.
     */
    private ZoneDTO zone;
    /** Id del equipo en el proveedor tal como llega, sin prefijo: solo sirve para casarlo con el catálogo. */
    @JsonIgnore
    private String providerTeamId;
    /**
     * Nombre de la tabla en el proveedor («2026 Torneo Apertura», «Eastern Conference»), aunque solo haya una:
     * distingue las tablas al congelarlas (el Apertura y el Clausura de la Liga MX van en la misma temporada).
     */
    @JsonIgnore
    private String providerTable;

    /**
     * Calculada con los partidos guardados porque el proveedor no ha respondido: sirve para enseñarla, pero no
     * aplica los desempates oficiales.
     */
    @JsonIgnore
    private boolean calculated;

    /**
     * Tabla a la que pertenece la fila: la del proveedor y, si no la da, su grupo; vacía si no hay ninguna. Es
     * la clave de la tabla en las predicciones de zonas y en la clasificación congelada.
     */
    @com.fasterxml.jackson.annotation.JsonProperty("tableKey")
    public String getTableKey() {
        String key = providerTable != null && !providerTable.isBlank() ? providerTable : group;
        return key == null ? "" : key.strip();
    }

    /** Zona de la tabla: su clave estable, su nombre y su tono (top, middle, bottom). */
    public record ZoneDTO(String key, String label, String tone) {
        public static ZoneDTO of(app.porrapp.model.SeasonFormat.Zone zone) {
            return zone == null ? null : new ZoneDTO(zone.key(), zone.label(), zone.tone().name());
        }
    }
}
