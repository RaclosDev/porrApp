package app.porrapp.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * Lo que llevaba en una jornada ya empezada quien salió de una liga superviviente: si vuelve a entrar, sigue
 * contando, con el resultado que tenga su partido.
 */
@Entity
@Table(name = "survivor_left_picks")
@Getter @NoArgsConstructor @AllArgsConstructor
public class SurvivorLeftPick {

    @EmbeddedId
    private Key id;

    /** Partido elegido; null si aún no había elegido. */
    @Column(name = "match_id")
    private Long matchId;

    /** «1» o «2», el equipo elegido; null si aún no había elegido. */
    @Column(length = 1)
    private String sign;

    @Embeddable
    @Getter @NoArgsConstructor @AllArgsConstructor @EqualsAndHashCode
    public static class Key implements java.io.Serializable {
        @Column(name = "league_id")
        private Long leagueId;
        @Column(name = "user_id")
        private Long userId;
        @Column(columnDefinition = "TEXT")
        private String round;
    }
}
