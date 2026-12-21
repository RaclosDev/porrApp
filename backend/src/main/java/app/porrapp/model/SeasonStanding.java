package app.porrapp.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.io.Serializable;
import java.time.Instant;

/**
 * Puesto final de un equipo en la fase regular de una competición, congelado al terminar esa fase: el que
 * corrige las predicciones de zonas. Ver {@code SeasonStandingsFreezer}.
 */
@Entity
@Table(name = "season_standings")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor
public class SeasonStanding {

    @EmbeddedId
    private Key id;

    @Column(name = "rank", nullable = false)
    private int rank;

    /** Zona del formato de temporada ({@link SeasonFormat.Zone#key()}); null si el puesto no cae en ninguna. */
    @Column(name = "zone_key", length = 40)
    private String zoneKey;

    @Column(name = "frozen_at", nullable = false)
    private Instant frozenAt;

    /** Competición (una temporada), tabla dentro de ella y equipo. */
    @Embeddable
    @Getter @Setter @NoArgsConstructor @AllArgsConstructor @EqualsAndHashCode
    public static class Key implements Serializable {
        @Column(name = "competition_id")
        private Long competitionId;
        /** Nombre de la tabla en el proveedor; vacío si no lo da. */
        @Column(name = "table_key", length = 120)
        private String tableKey;
        @Column(name = "team_id")
        private Long teamId;
    }
}
