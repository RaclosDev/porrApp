package app.porrapp.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/** Configuración de la calculadora de premios de una porra. Sin fila, la liga no la usa. */
@Entity
@Table(name = "league_prizes")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor
public class LeaguePrizes {

    @Id
    @Column(name = "league_id")
    private Long leagueId;

    /** {@link app.porrapp.dto.LeaguePrizesConfig} en JSON. */
    @Column(name = "config_json", nullable = false, columnDefinition = "TEXT")
    private String configJson;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
