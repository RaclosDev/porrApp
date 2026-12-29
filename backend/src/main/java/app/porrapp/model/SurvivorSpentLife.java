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

import java.time.Instant;

/** Jornada que no ganó quien salió de una liga superviviente: si vuelve a entrar, sigue contando. */
@Entity
@Table(name = "survivor_spent_lives")
@Getter @NoArgsConstructor @AllArgsConstructor
public class SurvivorSpentLife {

    @EmbeddedId
    private Key id;

    @Column(name = "lost_at")
    private Instant lostAt;

    /** No eligió equipo en esa jornada. */
    @Column(nullable = false)
    private boolean missed;

    /** Su equipo empató: gasta la vida o no según la regla que tenga la liga en cada momento. */
    @Column(nullable = false)
    private boolean draw;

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
