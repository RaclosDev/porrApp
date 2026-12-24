package app.porrapp.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;

/** Quien se fue de una liga con premios, con lo que hace falta para que los pagos ya acabados no cambien. */
@Entity
@Table(name = "league_prize_leavers")
@Getter @Setter @Builder @NoArgsConstructor @AllArgsConstructor
public class LeaguePrizeLeaver {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "league_id", nullable = false)
    private Long leagueId;

    /** {@code u} + id de usuario; tras borrar la cuenta, {@code p0} + id de la fila, que no lleva a nadie. */
    @Column(name = "player_key", nullable = false, length = 20)
    private String playerKey;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String name;

    @Column(name = "joined_at")
    private Instant joinedAt;

    @Column(name = "left_at", nullable = false)
    private Instant leftAt;

    @Column(name = "unpaid_since")
    private Instant unpaidSince;

    @Column(name = "paid_since")
    private Instant paidSince;

    @Column(name = "unpaid_before")
    private Instant unpaidBefore;

    /** Puntos en cada jornada acabada; con la clave vacía, los de la general si la liga había terminado. */
    @Column(name = "points_json", nullable = false, columnDefinition = "TEXT")
    private String pointsJson;
}
