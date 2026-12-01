package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;
import java.time.LocalDate;

/** Una quedada: el día en que la liga juega. Se crea sola con la primera partida o antes, programada. */
@Entity
@Table(name = "board_nights")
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
}
