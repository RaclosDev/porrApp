package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.Duration;
import java.time.Instant;

/** Un refresh token de una familia. Solo se guarda su SHA-256 en hexadecimal. */
@Entity
@Table(name = "refresh_tokens")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class RefreshToken {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "family_id", nullable = false)
    private Long familyId;

    @Column(name = "token_hash", nullable = false, unique = true, length = 64)
    private String tokenHash;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    /** Cuándo se cambió por el siguiente. Un token rotado que vuelve a llegar es una reutilización. */
    @Column(name = "rotated_at")
    private Instant rotatedAt;

    /**
     * Lo deja sin valor aunque nadie lo haya usado, porque se ha entregado otro en su lugar. Se guarda como rotado
     * antes de existir: fuera de cualquier margen, así que si alguien lo presenta es una reutilización.
     */
    public void supersede() {
        rotatedAt = createdAt.minus(Duration.ofDays(1));
    }

    /** Alguien lo cambió por el siguiente; uno sustituido sin usar ({@link #supersede}) no cuenta. */
    public boolean wasUsed() {
        return rotatedAt != null && !rotatedAt.isBefore(createdAt);
    }
}
