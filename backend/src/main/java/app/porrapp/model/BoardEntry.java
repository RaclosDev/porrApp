package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;
import java.util.UUID;

/** Un apunte de una partida: una ronda, una mano o el resultado final, según la hoja del juego. */
@Entity
@Table(name = "board_entries")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class BoardEntry {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "match_id", nullable = false)
    private Long matchId;

    @Column(nullable = false)
    private int number;

    @Column(length = 120)
    private String note;

    @Column(name = "client_request_id")
    private UUID clientRequestId;

    @Column(name = "created_by_user_id")
    private Long createdByUserId;

    @Builder.Default
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Builder.Default
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();
}
