package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/** Partido real; se sincroniza con el proveedor deportivo para tener los resultados en directo. */
@Entity
@Table(name = "matches")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder(toBuilder = true)
public class Match {

    /**
     * Por fecha y, a la misma hora, por id: sin el id, la base de datos los da en un orden distinto cada vez
     * que cambia un marcador y las tarjetas saltan de sitio. Sin fecha, al final.
     */
    public static final Comparator<Match> BY_DATE = Comparator
            .comparing(Match::getMatchDate, Comparator.nullsLast(Comparator.<Instant>naturalOrder()))
            .thenComparing(Match::getId, Comparator.nullsLast(Comparator.<Long>naturalOrder()));

    /** Orden de los cruces de un cuadro oficial, que no cambia si se aplaza uno. */
    public static final Comparator<Match> BY_BRACKET = Comparator
            .comparing((Match match) -> match.getBracketDate() != null ? match.getBracketDate() : match.getMatchDate(),
                    Comparator.nullsLast(Comparator.<Instant>naturalOrder()))
            .thenComparing(Match::getId, Comparator.nullsLast(Comparator.<Long>naturalOrder()));

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Equipo que juega como local (Conectado a la tabla de Equipos). */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "home_team_id")
    private Team homeTeam;

    /** Equipo que juega como visitante (Conectado a la tabla de Equipos). */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "away_team_id")
    private Team awayTeam;

    /** Ganador oficial del partido (útil para desempatar penaltis en eliminatorias). */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "winner_team_id")
    private Team winnerTeam;

    /** Competición a la que pertenece este partido (ej. Mundial 2026, Euro 2024). */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "competition_id")
    private Competition competition;

    /** Goles que ha marcado el local. Si es 'null', el partido aún no se ha jugado. */
    private Integer homeScore;
    
    private Integer awayScore;

    /** Serie al mejor de N partidas (LoL: 1, 3 o 5); null si el deporte no se juega por series. */
    @Column(name = "best_of")
    private Integer bestOf;

    /** Fecha y hora del partido ajustada al horario configurado en el servidor. */
    private Instant matchDate; 

    /** Fechas anteriores que puso el proveedor («fecha@cambio;», en milisegundos); las lee {@link #dateChanges}. */
    @Column(name = "past_dates", columnDefinition = "TEXT")
    private String pastDates;

    /**
     * Fecha que le da su sitio en el cuadro: la que tenía al conocerse los dos equipos. Null si no ha cambiado desde
     * entonces. Las elecciones se guardan por posición: un aplazamiento no puede moverlo.
     */
    @Column(name = "bracket_date")
    private Instant bracketDate;

    /** ¿Ya ha pitado el árbitro el final del partido (Full Time / FT)? */
    @Builder.Default
    private Boolean finished = false;

    /** La letra del grupo (Ej: "A", "B"). Si es una final o eliminatoria, esto estará vacío. */
    @Column(name = "group_name", length = 50)
    private String groupName;

    /** En qué fase del torneo estamos: "group" (grupos), "r16" (octavos), "final", etc. */
    @Builder.Default
    private String round = "group"; 

    /** El ID que usa la API externa oficial para no crear duplicados al sincronizar (único desde V44). */
    @Column(unique = true)
    private String externalId;

    /** El minuto actual del partido si está en directo (ej. "45'", "HT", "FT"). */
    private String displayClock;

    /** Estado canónico normalizado del partido (ej. SCHEDULED, LIVE, FINISHED, POSTPONED). */
    @Enumerated(EnumType.STRING)
    @Column(name = "status", length = 30)
    @Builder.Default
    private MatchStatusNormalized status = MatchStatusNormalized.SCHEDULED;

    /** Falló la puntuación de sus pronósticos: la sincronización la repite aunque ya tengan puntos provisionales. */
    @Column(name = "scoring_pending", nullable = false)
    @Builder.Default
    private boolean scoringPending = false;

    /** Puntos Fair Play del equipo local en este partido (tarjetas). */
    @Column(name = "home_fair_play")
    @Builder.Default
    private Integer homeFairPlay = 0;

    /** Puntos Fair Play del equipo visitante en este partido (tarjetas). */
    @Column(name = "away_fair_play")
    @Builder.Default
    private Integer awayFairPlay = 0;

    /** Con cuánto tiempo se empieza a apuntar: el margen de cierre y la semana de una jornada quedan de sobra dentro. */
    private static final java.time.Duration DATES_KEPT_FROM = java.time.Duration.ofDays(15);
    private static final int MAX_PAST_DATES = 40;

    /** Una fecha que tuvo el partido y cuándo dejó de tenerla. */
    public record DateChange(Instant date, Instant changedAt) {}

    /** El proveedor cambia la fecha: se apunta la que tenía, por si el partido ya se había cerrado con ella. */
    public void moveByProvider(Instant date, Instant now) {
        if (Objects.equals(matchDate, date)) return;
        if (id != null && matchDate != null && matchDate.isBefore(now.plus(DATES_KEPT_FROM))) keepDate(matchDate, now);
        matchDate = date;
    }

    /**
     * El proveedor lo cancela. Si ya se jugaba antes de su hora (o sin tenerla), sus predicciones se han visto: se
     * apunta que empezó, para que siga cerrado.
     */
    public void cancelledByProvider(Instant now) {
        boolean seen = status != null && status != MatchStatusNormalized.CANCELLED && !status.isOpenForPrediction();
        if (id != null && seen && (matchDate == null || matchDate.isAfter(now))) keepDate(now, now);
    }

    private void keepDate(Instant date, Instant now) {
        List<DateChange> changes = new ArrayList<>(dateChanges());
        changes.add(new DateChange(date, now));
        StringBuilder text = new StringBuilder();
        for (DateChange change : changes.subList(Math.max(0, changes.size() - MAX_PAST_DATES), changes.size())) {
            text.append(change.date().toEpochMilli()).append('@').append(change.changedAt().toEpochMilli()).append(';');
        }
        pastDates = text.toString();
    }

    /** Fechas anteriores del partido, de la más antigua a la última. */
    public List<DateChange> dateChanges() {
        if (pastDates == null || pastDates.isEmpty()) return List.of();
        List<DateChange> changes = new ArrayList<>();
        for (String change : pastDates.split(";")) {
            int at = change.indexOf('@');
            changes.add(new DateChange(Instant.ofEpochMilli(Long.parseLong(change.substring(0, at))),
                    Instant.ofEpochMilli(Long.parseLong(change.substring(at + 1)))));
        }
        return changes;
    }
}
