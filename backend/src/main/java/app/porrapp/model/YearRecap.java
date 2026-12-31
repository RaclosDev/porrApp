package app.porrapp.model;

import app.porrapp.dto.YearRecapDTO.Card;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;

/** Resumen del año de una persona y qué ha hecho con él. */
@Entity
@Table(name = "year_recaps")
@Getter @Setter
public class YearRecap {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false) @JoinColumn(name = "user_id") private UserAccount user;
    @Column(name = "recap_year", nullable = false) private int year;
    /** Lo que abre el resumen sin iniciar sesión; no da acceso a nada más. */
    @Column(nullable = false, unique = true, length = 43) private String token;
    @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb")
    private List<Card> cards = List.of();
    @Column(nullable = false) private Instant createdAt = Instant.now();
    private Instant sentAt;
    private Instant firstOpenedAt;
    private Instant lastOpenedAt;
    @Column(nullable = false) private int openCount;
    private Instant finishedAt;
    private Instant sharedAt;
}
