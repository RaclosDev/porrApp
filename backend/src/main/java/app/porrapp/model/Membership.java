package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;
import java.io.Serializable;
import java.time.Instant;

/** Pertenencia de un usuario a una liga (relación muchos a muchos). */
@Entity
@Table(name = "memberships")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class Membership {

    @EmbeddedId
    private MembershipId id;

    @ManyToOne(fetch = FetchType.LAZY)
    @MapsId("userId")
    @JoinColumn(name = "user_id")
    private UserAccount user;

    @ManyToOne(fetch = FetchType.LAZY)
    @MapsId("leagueId")
    @JoinColumn(name = "league_id")
    private League league;

    /** Rol del usuario dentro del grupo (Ej. MEMBER, ADMIN). */
    @Column(nullable = false, length = 20)
    @Builder.Default
    private String role = "MEMBER";

    /** Estado del pago de la cuota en el grupo (PENDING, PAID). */
    @Column(name = "payment_status", length = 20)
    @Builder.Default
    private String paymentStatus = "PENDING";

    /** Cuándo dejó de estar pagado quien ya lo estaba; null si está pagado o no ha pagado nunca. */
    @Column(name = "unpaid_since")
    private Instant unpaidSince;

    /** Cuándo se marcó como pagado; null si no lo está o si se marcó antes de guardarlo. */
    @Column(name = "paid_since")
    private Instant paidSince;

    /** Lo que decía {@link #unpaidSince} antes de marcar el pago, por si se marcó por error. */
    @Column(name = "unpaid_before")
    private Instant unpaidBefore;

    /** Fecha en la que el usuario se unió al grupo mediante el código. */
    @Builder.Default
    private Instant joinedAt = Instant.now();

    @Embeddable
    @Getter @Setter @NoArgsConstructor @AllArgsConstructor @EqualsAndHashCode
    public static class MembershipId implements Serializable {
        private Long userId;
        private Long leagueId;
    }
}
