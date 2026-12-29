package app.porrapp.model;

import app.porrapp.dto.BoardDTO.Rules;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;

/** Juego de una liga de juegos de mesa: su hoja (cómo se apunta) y sus reglas. */
@Entity
@Table(name = "board_games")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class BoardGame {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "league_id", nullable = false)
    private Long leagueId;

    @Column(nullable = false, length = 60)
    private String name;

    /** Plantilla del catálogo de la que salió, si salió de una. */
    @Column(name = "template_key", length = 60)
    private String templateKey;

    @Column(nullable = false, length = 16)
    private String sheet;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private Rules rules;

    @Builder.Default
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    /** Sale de lo que se puede editar, así que cambia con ello sin guardarla aparte. */
    public int version() {
        return String.join("\n", name, sheet, String.valueOf(rules)).hashCode();
    }
}
