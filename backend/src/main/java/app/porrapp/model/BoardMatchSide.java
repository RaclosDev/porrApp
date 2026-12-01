package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.util.HashMap;
import java.util.Map;

/** Un lado de una partida: una persona, una pareja o un bando. Al terminar guarda su puesto y sus puntos de liga. */
@Entity
@Table(name = "board_match_sides")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class BoardMatchSide {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "match_id", nullable = false)
    private Long matchId;

    @Column(nullable = false)
    private int seat;

    /** Nombre del equipo o bando, si lo tiene. */
    @Column(length = 60)
    private String name;

    /** Datos extra de este lado en la partida (color, facción, mazo…). */
    @Builder.Default
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private Map<String, String> fields = new HashMap<>();

    @Column(name = "final_total")
    private Long finalTotal;

    private Integer placement;

    @Column(name = "league_points")
    private Integer leaguePoints;
}
