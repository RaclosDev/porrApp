package app.porrapp.model;

import app.porrapp.dto.PokerDTO.BlindClock;
import app.porrapp.dto.PokerDTO.Entry;
import app.porrapp.dto.PokerDTO.Settings;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.LocalDate;
import java.util.List;

@Entity
@Table(name = "poker_sessions")
@Getter
@Setter
public class PokerSession {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long leagueId;

    @Column(nullable = false)
    private LocalDate scheduledOn;

    /** Dónde se juega («Casa de Dani»); null si no se ha dicho. */
    private String placeName;
    /** Dirección para abrirla en un mapa; solo la ven los miembros de la liga. */
    private String placeAddress;

    /** Hora de empezar; null si no se ha dicho. */
    private java.time.LocalTime startTime;

    /** Clave de idempotencia con la que se programó (única en la liga); null desde una web antigua. */
    @Column(length = 64)
    private String creationKey;

    private Long startedAt;
    private Long closedAt;

    @Column(nullable = false)
    private long revision;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private Settings settings;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<Entry> entries = List.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<Long> eliminations = List.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private BlindClock blindClock;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<app.porrapp.dto.PokerDTO.Edit> edits = List.of();

    /** Eliminados que volvieron con una recompra, para devolverlos a su puesto si se deshace. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<app.porrapp.dto.PokerDTO.Comeback> comebacks = List.of();
}
