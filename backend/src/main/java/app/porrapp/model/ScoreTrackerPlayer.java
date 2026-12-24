package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

/** Jugador de una liga de marcador: tiene nombre y no hace falta que tenga cuenta; quien tiene cuenta puede reclamarlo. */
@Entity
@Table(name = "score_tracker_players")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class ScoreTrackerPlayer {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "league_id", nullable = false)
    private Long leagueId;

    @Column(nullable = false, length = 40)
    private String name;

    @Column(nullable = false)
    private int position;

    /** Cuenta que ha reclamado este jugador como suyo; casi siempre vacío (los jugadores son solo un nombre). */
    @Column(name = "user_id")
    private Long userId;

    /** Lo creó la app al entrar esa cuenta, y aún puede decir que es otro de los apuntados a mano. */
    @Column(name = "created_for_account", nullable = false)
    private boolean createdForAccount;

    /** Póker: cómo era este invitado antes de que su cuenta dijera ser él; null si no lo ha reclamado nadie. */
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.JSON)
    @Column(name = "guest_before", columnDefinition = "jsonb")
    private GuestBefore guestBefore;

    /**
     * @param sessions torneos en los que ya estaba el invitado
     * @param shared   de esos, los que no habían empezado y en los que la cuenta también estaba confirmada
     */
    public record GuestBefore(String name, java.util.List<Long> sessions, java.util.List<Long> shared) {
    }
}
