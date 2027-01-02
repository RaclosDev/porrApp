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
import java.util.UUID;

/** Dinero que quien administra apunta en el saldo de una persona, en una liga que se paga por jornadas. */
@Entity
@Table(name = "league_cash_moves")
@Getter @Setter @Builder @NoArgsConstructor @AllArgsConstructor
public class LeagueCashMove {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "league_id", nullable = false)
    private Long leagueId;

    /** La misma que en {@link app.porrapp.dto.LeaguePrizesConfig#excluded()}. */
    @Column(name = "player_key", nullable = false, length = 20)
    private String playerKey;

    /** Lo que ha puesto; en negativo, lo que se le ha pagado. */
    @Column(name = "amount_cents", nullable = false)
    private int amountCents;

    /** La pone la web: repetir el envío no apunta el dinero dos veces. */
    @Column(name = "request_id", nullable = false)
    private UUID requestId;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
}
