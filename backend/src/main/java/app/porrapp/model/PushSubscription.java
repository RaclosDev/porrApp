package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;


/** Un dispositivo (navegador o PWA instalada) en el que el usuario aceptó recibir avisos push. */
@Entity
@org.hibernate.annotations.DynamicUpdate
@Table(name = "push_subscriptions")
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class PushSubscription {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private boolean receiptsEnabled;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private UserAccount user;

    /** URL del servicio push del navegador (FCM, Apple, Mozilla...). Identifica el dispositivo. */
    @Column(nullable = false, unique = true, columnDefinition = "TEXT")
    private String endpoint;

    /** Clave pública P-256 del navegador, en base64url. */
    @Column(nullable = false)
    private String p256dh;

    /** Secreto de autenticación del navegador, en base64url. */
    @Column(nullable = false)
    private String auth;

    @Builder.Default
    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    /**
     * Última vez que el dispositivo volvió a mandar su registro, que es cada vez que se abre la app.
     * Dice cuánto hace que un dispositivo da señales, no si le llegan los avisos.
     */
    @Builder.Default
    @Column(name = "last_seen_at", nullable = false)
    private Instant lastSeenAt = Instant.now();
}
