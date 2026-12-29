package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

import java.io.Serializable;
import java.time.Instant;

/**
 * Recordatorio ya enviado a un usuario: por un partido sin predicción ({@link #MATCH}) o por una jornada de
 * superviviente sin equipo elegido ({@link #survivor}), identificada por uno de sus partidos.
 */
@Entity
@Table(name = "match_reminders_sent")
@Getter @Setter @NoArgsConstructor
public class MatchReminderSent {

    /** Aviso de partido sin predecir. */
    public static final String MATCH = "MATCH";

    /** Salió como notificación a algún dispositivo. */
    public static final String PUSH = "PUSH";

    /** Salió por correo, porque ningún dispositivo de la cuenta recibe avisos. */
    public static final String EMAIL = "EMAIL";

    /** Aviso de jornada sin elegir equipo en una liga superviviente. */
    public static String survivor(Long leagueId) {
        return "SURVIVOR:" + leagueId;
    }

    /** Aviso de porra sin rellenar en una liga de cuadro de un torneo oficial: sus partidos son de muchas ligas. */
    public static String bracket(Long leagueId) {
        return "BRACKET:" + leagueId;
    }

    @EmbeddedId
    private Key id;

    @Column(name = "sent_at", nullable = false)
    private Instant sentAt;

    /** Por dónde salió: {@link #PUSH} o {@link #EMAIL}. */
    @Column(name = "channel", nullable = false, length = 10)
    private String channel = PUSH;

    /** Recordatorio que salió como notificación. */
    public MatchReminderSent(Key id, Instant sentAt) {
        this(id, sentAt, PUSH);
    }

    public MatchReminderSent(Key id, Instant sentAt, String channel) {
        this.id = id;
        this.sentAt = sentAt;
        this.channel = channel;
    }

    @Embeddable
    @Getter @Setter @NoArgsConstructor @AllArgsConstructor @EqualsAndHashCode
    public static class Key implements Serializable {
        @Column(name = "user_id")
        private Long userId;
        @Column(name = "match_id")
        private Long matchId;
        @Column(name = "kind")
        private String kind;

        public Key(Long userId, Long matchId) {
            this(userId, matchId, MATCH);
        }
    }
}
