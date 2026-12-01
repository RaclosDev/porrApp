package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

import java.io.Serializable;

/** Jugador que forma parte de un lado de una partida. */
@Entity
@Table(name = "board_side_players")
@IdClass(BoardSidePlayer.Key.class)
@Getter @Setter @NoArgsConstructor @AllArgsConstructor
public class BoardSidePlayer {

    @Id
    @Column(name = "side_id")
    private Long sideId;

    @Id
    @Column(name = "player_id")
    private Long playerId;

    @Column(name = "league_id", nullable = false)
    private Long leagueId;

    @EqualsAndHashCode @NoArgsConstructor @AllArgsConstructor
    public static class Key implements Serializable {
        private Long sideId;
        private Long playerId;
    }
}
