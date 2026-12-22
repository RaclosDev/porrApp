package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

import java.io.Serializable;

/** Respuesta de un jugador a una quedada programada: viene, no viene o quizá. */
@Entity
@Table(name = "board_night_players")
@IdClass(BoardNightPlayer.Key.class)
@Getter @Setter @NoArgsConstructor @AllArgsConstructor
public class BoardNightPlayer {

    @Id
    @Column(name = "night_id")
    private Long nightId;

    @Id
    @Column(name = "player_id")
    private Long playerId;

    @Column(nullable = false, length = 5)
    private String answer;

    /** Juega el torneo de la quedada: se elige al empezarlo y no depende de lo que conteste después. */
    @Column(name = "in_tournament", nullable = false)
    private boolean inTournament;

    public BoardNightPlayer(Long nightId, Long playerId, String answer) {
        this(nightId, playerId, answer, false);
    }

    @EqualsAndHashCode @NoArgsConstructor @AllArgsConstructor
    public static class Key implements Serializable {
        private Long nightId;
        private Long playerId;
    }
}
