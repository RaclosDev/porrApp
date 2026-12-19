package app.porrapp.service.notification;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.UserAccountRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Pregunta a la app de Android si tiene los avisos activados.
 *
 * <p>Al volver a la app desde los ajustes del móvil, la pantalla que se reanuda es la de Chrome con
 * la web: el código de la app no llega a ejecutarse y la web no sabe si se han activado o
 * desactivado. La web pide una consulta; el servidor manda al móvil un mensaje silencioso de FCM
 * (llega aunque las notificaciones estén desactivadas) y la app contesta con el estado real, que la
 * web recoge unos instantes después.
 *
 * <p>Las consultas viven en memoria unos minutos: si se pierden (un reinicio), la web se queda como
 * estaba.
 */
@Service
public class NativePushProbeService {

    private static final Duration LIFETIME = Duration.ofMinutes(2);
    private static final int MAX_PENDING = 10_000;

    private final PushSubscriptionRepository subscriptions;
    private final UserAccountRepository users;
    private final FcmSender fcm;
    private final Clock clock;
    private final PlatformTransactionManager transactionManager;

    private final Map<UUID, Probe> probes = new ConcurrentHashMap<>();

    @Autowired
    public NativePushProbeService(PushSubscriptionRepository subscriptions, UserAccountRepository users,
                                  FcmSender fcm, PlatformTransactionManager transactionManager) {
        this(subscriptions, users, fcm, Clock.systemUTC(), transactionManager);
    }

    NativePushProbeService(PushSubscriptionRepository subscriptions, UserAccountRepository users,
                           FcmSender fcm, Clock clock, PlatformTransactionManager transactionManager) {
        this.subscriptions = subscriptions;
        this.users = users;
        this.fcm = fcm;
        this.clock = clock;
        this.transactionManager = transactionManager;
    }

    private static final class Probe {
        final Long userId;
        final Instant createdAt;
        volatile Boolean enabled;

        Probe(Long userId, Instant createdAt) {
            this.userId = userId;
            this.createdAt = createdAt;
        }
    }

    /**
     * Manda la consulta al móvil de {@code token}, que tiene que ser de esta cuenta. La lectura va en una
     * transacción corta y el envío a FCM (hasta 15 s) fuera de ella, para no retener una conexión de la
     * base de datos mientras se espera a la red.
     */
    public UUID start(String email, String token) {
        if (!FcmSender.isValidToken(token) || !fcm.isEnabled()) {
            throw BusinessException.badRequest("Dispositivo no válido.");
        }
        TransactionTemplate readOnly = new TransactionTemplate(transactionManager);
        readOnly.setReadOnly(true);
        Target target = readOnly.execute(status -> {
            UserAccount user = users.findByGoogleEmail(email)
                    .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));
            String endpoint = FcmSender.endpointFor(token);
            PushSubscription device = subscriptions.findByEndpoint(endpoint)
                    .filter(subscription -> subscription.getUser().getId().equals(user.getId()))
                    .orElseThrow(() -> BusinessException.notFound("Este móvil no tiene los avisos registrados."));
            return new Target(user.getId(), device.getEndpoint());
        });
        cleanUp();
        if (probes.size() >= MAX_PENDING) throw BusinessException.conflict("Inténtalo de nuevo en un momento.");
        UUID id = UUID.randomUUID();
        probes.put(id, new Probe(target.userId(), clock.instant()));
        WebPushSender.Result result = fcm.sendData(target.endpoint(), Map.of("estado", id.toString()), 60);
        if (result == WebPushSender.Result.GONE) {
            WebPushSender.logGone(target.endpoint(), target.userId());
            new TransactionTemplate(transactionManager).executeWithoutResult(
                    status -> subscriptions.deleteByEndpointAndUserId(target.endpoint(), target.userId()));
        }
        return id;
    }

    private record Target(Long userId, String endpoint) {
    }

    /** La respuesta de la app. El identificador aleatorio de la consulta es lo que la autoriza. */
    public void answer(UUID id, boolean enabled) {
        if (id == null) return;
        Probe probe = probes.get(id);
        if (probe != null && !expired(probe)) probe.enabled = enabled;
    }

    /** Lo que ha contestado la app, o null si todavía no ha contestado. */
    public Boolean result(String email, UUID id) {
        Probe probe = id == null ? null : probes.get(id);
        if (probe == null || expired(probe)) return null;
        Long userId = users.findByGoogleEmail(email).map(UserAccount::getId).orElse(null);
        return probe.userId.equals(userId) ? probe.enabled : null;
    }

    private boolean expired(Probe probe) {
        return probe.createdAt.plus(LIFETIME).isBefore(clock.instant());
    }

    private void cleanUp() {
        probes.values().removeIf(this::expired);
    }
}
