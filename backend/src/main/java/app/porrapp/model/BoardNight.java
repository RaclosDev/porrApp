package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.DynamicUpdate;

import java.time.Instant;
import java.time.LocalDate;

/** Una quedada: el día en que la liga juega. Se crea sola con la primera partida o antes, programada. */
@Entity
@Table(name = "board_nights")
// Solo lo cambiado: apuntar toca la noche a la vez que otro la programa o monta un torneo.
@DynamicUpdate
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class BoardNight {

    public static final String FORMAT_SWISS = "SWISS";
    public static final String FORMAT_LEAGUE = "LEAGUE";
    public static final String FORMAT_KNOCKOUT = "KNOCKOUT";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "league_id", nullable = false)
    private Long leagueId;

    @Column(name = "played_on", nullable = false)
    private LocalDate playedOn;

    @Column(length = 80)
    private String title;

    @Builder.Default
    @Column(nullable = false)
    private boolean scheduled = false;

    /** Formato de torneo de la quedada, o nada si es una quedada normal. */
    @Column(length = 12)
    private String format;

    @Column(name = "format_game_id")
    private Long formatGameId;

    @Column(name = "created_by_user_id")
    private Long createdByUserId;

    @Builder.Default
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    /** La última vez que se empezó una partida o se apuntó algo; nada si aún no se ha jugado. */
    @Column(name = "active_at")
    private Instant activeAt;

    /** Cuándo se preguntó si seguían jugando, si nadie ha apuntado desde entonces. */
    @Column(name = "asked_at")
    private Instant askedAt;

    /** Cuándo se terminó la noche; nada mientras sigue abierta. */
    @Column(name = "closed_at")
    private Instant closedAt;
}
