package app.porrapp.model;

import app.porrapp.dto.BoardDTO.Rules;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Una partida de un juego dentro de una quedada. Guarda una copia de las reglas del juego al empezarla, así
 * que cambiar el juego no altera partidas ya jugadas.
 */
@Entity
@Table(name = "board_matches")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class BoardMatch {

    public static final String PLAYING = "PLAYING";
    public static final String FINISHED = "FINISHED";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "league_id", nullable = false)
    private Long leagueId;

    @Column(name = "night_id", nullable = false)
    private Long nightId;

    @Column(name = "game_id", nullable = false)
    private Long gameId;

    /** Número de la partida dentro de su quedada (1, 2, 3…). */
    @Column(nullable = false)
    private int number;

    @Column(nullable = false, length = 16)
    private String sheet;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private Rules rules;

    /** Datos extra de la partida (expansión, misión…). */
    @Builder.Default
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private Map<String, String> fields = new HashMap<>();

    @Builder.Default
    @Column(nullable = false, length = 10)
    private String status = PLAYING;

    @Column(name = "tournament_round")
    private Integer tournamentRound;

    /** Enlace de solo lectura para quien mira sin cuenta. */
    @Column(name = "watch_token", nullable = false, length = 32, unique = true)
    private String watchToken;

    /** Sube con cada cambio; las correcciones lo comprueban para no pisar lo que apuntó otro móvil. */
    @Builder.Default
    @Column(nullable = false)
    private int version = 0;

    @Column(name = "created_by_user_id")
    private Long createdByUserId;

    /** Clave de quien la crea: repetir la petición (reintento de red) devuelve la partida ya creada. */
    @Column(name = "client_request_id")
    private UUID clientRequestId;

    @Builder.Default
    @Column(name = "started_at", nullable = false)
    private Instant startedAt = Instant.now();

    /** Cuándo terminó. Si está en curso y lo lleva, cuándo se reabrió: da margen para corregirla. */
    @Column(name = "finished_at")
    private Instant finishedAt;

    public boolean isPlaying() {
        return PLAYING.equals(status);
    }
}
