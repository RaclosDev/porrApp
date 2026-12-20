package app.porrapp.service.notification;

import app.porrapp.dto.PushConfigResponse;
import app.porrapp.dto.PushPreferencesRequest;
import app.porrapp.dto.PushSubscriptionRequest;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.UserAccountRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/** Dispositivos suscritos a avisos push y preferencias de avisos de cada usuario. */
@Slf4j
@Service
@RequiredArgsConstructor
public class PushSubscriptionService {

    private static final int MAX_ENDPOINT_LENGTH = 2048;
    private static final int MAX_KEY_LENGTH = 255;
    static final int MAX_SUBSCRIPTIONS_PER_USER = 10;
    /** Los dispositivos de la app no usan las claves de Web Push: la columna no admite vacíos. */
    static final String NATIVE_KEY = "fcm";
    /**
     * Sin volver a registrarse en este tiempo, un dispositivo se da por abandonado. Es el plazo en el que
     * Google caduca un token de Android sin uso. No puede ser corto: un dispositivo que no abre la app
     * sigue recibiendo avisos, y entre temporadas pasan meses sin que nadie la abra.
     */
    static final Duration ABANDONED_AFTER = Duration.ofDays(270);

    private final PushSubscriptionRepository subscriptionRepository;
    private final UserAccountRepository userAccountRepository;
    private final WebPushSender sender;
    private final PlatformTransactionManager transactionManager;

    @Transactional(readOnly = true)
    public PushConfigResponse config(String email) {
        UserAccount user = findUser(email);
        return new PushConfigResponse(sender.publicKey(), user.isMatchRemindersEnabled(),
                user.isMemberJoinedAlertsEnabled(), user.isMatchdayFinishedAlertsEnabled(),
                user.isPokerAlertsEnabled(), user.isBoardGameAlertsEnabled(), sender.isNativeEnabled());
    }

    /**
     * Guarda el dispositivo; si ya estaba con otra cuenta (cambio de sesión en el mismo navegador,
     * con las mismas claves), pasa a esta. Cada usuario conserva como mucho
     * {@link #MAX_SUBSCRIPTIONS_PER_USER} dispositivos.
     */
    @Transactional
    public void subscribe(String email, PushSubscriptionRequest request) {
        String endpoint = validEndpoint(request.endpoint());
        String p256dh = validKey(request.p256dh());
        String auth = validKey(request.auth());
        UserAccount user = findUser(email);
        Optional<PushSubscription> existing = subscriptionRepository.findByEndpoint(endpoint);
        if (existing.isPresent()) {
            PushSubscription subscription = existing.get();
            // El mismo navegador vuelve a mandar las mismas claves. Con otras, quien envía el
            // endpoint no es ese navegador: no se le pasan los avisos de otra cuenta.
            boolean sameBrowser = subscription.getP256dh().equals(p256dh) && subscription.getAuth().equals(auth);
            if (!sameBrowser && !subscription.getUser().getId().equals(user.getId())) {
                throw BusinessException.conflict("Este dispositivo ya está suscrito con otra cuenta.");
            }
            if (!sameBrowser || !subscription.getUser().getId().equals(user.getId())) subscription.setReceiptsEnabled(false);
            subscription.setUser(user);
            subscription.setP256dh(p256dh);
            subscription.setAuth(auth);
            subscription.setLastSeenAt(Instant.now());
            subscriptionRepository.save(subscription);
            return;
        }
        // Un usuario no necesita más que unos pocos dispositivos: se descartan los más antiguos.
        List<PushSubscription> current = subscriptionRepository.findByUserIdOrderByCreatedAtAsc(user.getId());
        int excess = current.size() - (MAX_SUBSCRIPTIONS_PER_USER - 1);
        if (excess > 0) {
            subscriptionRepository.deleteAll(current.subList(0, excess));
        }
        subscriptionRepository.save(PushSubscription.builder()
                .endpoint(endpoint)
                .user(user)
                .p256dh(p256dh)
                .auth(auth)
                .build());
    }

    /**
     * Guarda el dispositivo de la app de Android (su token de FCM). El token solo lo conoce la app
     * de ese móvil, que lo da tras comprobar quién lo pide: si estaba con otra cuenta (cambio de
     * sesión en el mismo móvil), pasa a esta.
     *
     * <p>Un token que el servidor no tiene se comprueba antes con Google. Si Google ya no lo admite no
     * se guarda y se responde 410: guardarlo dejaría a la web creyendo que el móvil está registrado
     * cuando cada aviso se perdería, y con el 410 la web sigue con los avisos de Chrome. La consulta
     * a Google va fuera de las transacciones, para no retener una conexión mientras se espera a la red.
     */
    public void subscribeNative(String email, String token) {
        if (!FcmSender.isValidToken(token)) throw BusinessException.badRequest("Dispositivo no válido.");
        if (!sender.isNativeEnabled()) {
            throw BusinessException.conflict("Los avisos de la app no están disponibles ahora mismo.");
        }
        String endpoint = FcmSender.endpointFor(token);
        TransactionTemplate readOnly = new TransactionTemplate(transactionManager);
        readOnly.setReadOnly(true);
        Long userId = readOnly.execute(status -> findUser(email).getId());
        boolean known = Boolean.TRUE.equals(readOnly.execute(
                status -> subscriptionRepository.findByEndpoint(endpoint).isPresent()));
        if (!known && sender.validateNative(endpoint) == WebPushSender.Result.GONE) {
            log.info("El usuario {} quiere registrar un móvil cuyo token Google ya no admite: no se guarda", userId);
            throw new BusinessException(org.springframework.http.HttpStatus.GONE,
                    "Google ya no admite el registro de avisos de este móvil.");
        }
        new TransactionTemplate(transactionManager).executeWithoutResult(status -> storeNative(email, endpoint));
    }

    private void storeNative(String email, String endpoint) {
        UserAccount user = findUser(email);
        Optional<PushSubscription> existing = subscriptionRepository.findByEndpoint(endpoint);
        if (existing.isPresent()) {
            PushSubscription subscription = existing.get();
            if (!subscription.getUser().getId().equals(user.getId())) {
                subscription.setReceiptsEnabled(false);
                subscription.setUser(user);
            }
            subscription.setLastSeenAt(Instant.now());
            subscriptionRepository.save(subscription);
            return;
        }
        List<PushSubscription> current = subscriptionRepository.findByUserIdOrderByCreatedAtAsc(user.getId());
        int excess = current.size() - (MAX_SUBSCRIPTIONS_PER_USER - 1);
        if (excess > 0) {
            subscriptionRepository.deleteAll(current.subList(0, excess));
        }
        subscriptionRepository.save(PushSubscription.builder()
                .endpoint(endpoint)
                .user(user)
                .p256dh(NATIVE_KEY)
                .auth(NATIVE_KEY)
                .build());
    }

    /**
     * La app de Android avisa de que Google le ha cambiado el token, sin esperar a que se abra la web: el
     * dispositivo sigue siendo el mismo y pasa a su token nuevo. No lleva sesión (la app puede estar
     * cerrada): lo que autoriza el cambio es conocer el token anterior, que solo tienen ese móvil y el
     * servidor. La consulta a Google va fuera de las transacciones.
     */
    public void replaceNativeToken(String previous, String current) {
        if (!FcmSender.isValidToken(previous) || !FcmSender.isValidToken(current)) {
            throw BusinessException.badRequest("Dispositivo no válido.");
        }
        if (previous.equals(current)) return;
        String from = FcmSender.endpointFor(previous);
        String to = FcmSender.endpointFor(current);
        TransactionTemplate readOnly = new TransactionTemplate(transactionManager);
        readOnly.setReadOnly(true);
        boolean registered = Boolean.TRUE.equals(readOnly.execute(
                status -> subscriptionRepository.findByEndpoint(from).isPresent()));
        if (!registered) throw BusinessException.notFound("Este móvil no tiene los avisos registrados.");
        if (sender.validateNative(to) == WebPushSender.Result.GONE) {
            throw new BusinessException(org.springframework.http.HttpStatus.GONE,
                    "Google ya no admite el registro de avisos de este móvil.");
        }
        new TransactionTemplate(transactionManager).executeWithoutResult(status -> {
            PushSubscription device = subscriptionRepository.findByEndpoint(from).orElse(null);
            if (device == null) return;
            if (subscriptionRepository.findByEndpoint(to).isPresent()) {
                // La web ya había registrado el token nuevo: sobra el anterior.
                subscriptionRepository.delete(device);
            } else {
                device.setEndpoint(to);
                device.setLastSeenAt(Instant.now());
                subscriptionRepository.save(device);
            }
            log.info("El móvil del usuario {} pasa a un token de avisos nuevo", device.getUser().getId());
        });
    }

    /**
     * Si Google sigue admitiendo el token de la app; solo es false cuando lo da por caducado. La app lo
     * pregunta para pedir un token nuevo en vez de seguir entregando uno muerto.
     */
    public boolean nativeTokenAlive(String token) {
        if (!FcmSender.isValidToken(token)) throw BusinessException.badRequest("Dispositivo no válido.");
        return sender.validateNative(FcmSender.endpointFor(token)) != WebPushSender.Result.GONE;
    }

    /** Da de baja los dispositivos que llevan {@link #ABANDONED_AFTER} sin volver a registrarse. */
    @Scheduled(cron = "0 15 4 * * *")
    @SchedulerLock(name = "pushAbandonedDevices", lockAtMostFor = "PT10M")
    public void deleteAbandoned() {
        int deleted = subscriptionRepository.deleteLastSeenBefore(Instant.now().minus(ABANDONED_AFTER));
        if (deleted > 0) log.info("Dados de baja {} dispositivos de avisos sin señales en {} días", deleted,
                ABANDONED_AFTER.toDays());
    }

    @Transactional
    public void unsubscribeNative(String email, String token) {
        if (!FcmSender.isValidToken(token)) return;
        subscriptionRepository.deleteByEndpointAndUserId(FcmSender.endpointFor(token), findUser(email).getId());
    }

    @Transactional
    public void unsubscribe(String email, String endpoint) {
        if (endpoint == null || endpoint.isBlank()) return;
        subscriptionRepository.deleteByEndpointAndUserId(endpoint.trim(), findUser(email).getId());
    }

    /** El dispositivo al que se manda la prueba, con lo que hace falta para enviarla sin la entidad. */
    private record TestTarget(Long userId, String endpoint, String p256dh, String auth) {
    }

    /**
     * Manda un aviso de prueba al dispositivo. La lectura y el borrado de un dispositivo caducado van cada
     * uno en su transacción corta: el envío espera a la red (hasta 15 s) y no puede retener una conexión
     * de la base de datos.
     */
    public void testNotification(String email, String endpoint) {
        TransactionTemplate readOnly = new TransactionTemplate(transactionManager);
        readOnly.setReadOnly(true);
        TestTarget target = readOnly.execute(status -> {
            UserAccount user = findUser(email);
            String deviceEndpoint = FcmSender.isNativeEndpoint(endpoint)
                    && FcmSender.isValidToken(endpoint.substring(FcmSender.ENDPOINT_PREFIX.length()))
                    ? endpoint : validEndpoint(endpoint);
            PushSubscription device = subscriptionRepository.findByEndpoint(deviceEndpoint)
                    .filter(subscription -> subscription.getUser().getId().equals(user.getId()))
                    .orElseThrow(() -> BusinessException.badRequest("Activa primero los avisos en este dispositivo."));
            return new TestTarget(user.getId(), device.getEndpoint(), device.getP256dh(), device.getAuth());
        });
        String payload = """
                {"title":"Prueba de notificaciones","body":"Este dispositivo puede recibir los avisos de porrApp.",
                 "url":"/","tag":"push-test"}
                """;
        WebPushSender.Result result = sender.send(target.endpoint(), target.p256dh(), target.auth(), payload, 60,
                target.userId());
        if (result == WebPushSender.Result.GONE) {
            new TransactionTemplate(transactionManager).executeWithoutResult(
                    status -> subscriptionRepository.deleteByEndpointAndUserId(target.endpoint(), target.userId()));
            throw new BusinessException(org.springframework.http.HttpStatus.GONE,
                    "El registro de este dispositivo ha caducado. Vuelve a activar los avisos.");
        }
        if (result != WebPushSender.Result.SENT) {
            throw BusinessException.conflict("El servicio de notificaciones no ha aceptado la prueba. Inténtalo de nuevo más tarde.");
        }
    }

    @Transactional
    public void setPreferences(String email, PushPreferencesRequest preferences) {
        UserAccount user = findUser(email);
        if (preferences.remindersEnabled() != null) user.setMatchRemindersEnabled(preferences.remindersEnabled());
        if (preferences.memberJoinedEnabled() != null) user.setMemberJoinedAlertsEnabled(preferences.memberJoinedEnabled());
        if (preferences.matchdayFinishedEnabled() != null) {
            user.setMatchdayFinishedAlertsEnabled(preferences.matchdayFinishedEnabled());
        }
        if (preferences.pokerEnabled() != null) user.setPokerAlertsEnabled(preferences.pokerEnabled());
        if (preferences.boardGamesEnabled() != null) user.setBoardGameAlertsEnabled(preferences.boardGamesEnabled());
        userAccountRepository.save(user);
    }

    private UserAccount findUser(String email) {
        return userAccountRepository.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));
    }

    private static String validEndpoint(String endpoint) {
        if (endpoint == null || endpoint.isBlank() || endpoint.length() > MAX_ENDPOINT_LENGTH) {
            throw BusinessException.badRequest("Suscripción push no válida.");
        }
        try {
            URI uri = URI.create(endpoint.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme()) || !isKnownPushService(uri.getHost())) {
                throw BusinessException.badRequest("Suscripción push no válida.");
            }
        } catch (IllegalArgumentException e) {
            throw BusinessException.badRequest("Suscripción push no válida.");
        }
        return endpoint.trim();
    }

    /**
     * El servidor hace POST a esta URL: solo se aceptan los servicios push de los navegadores para que
     * nadie pueda usarlo contra otras direcciones.
     */
    static boolean isKnownPushService(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(java.util.Locale.ROOT);
        return PUSH_SERVICE_DOMAINS.stream().anyMatch(domain -> h.equals(domain) || h.endsWith("." + domain));
    }

    private static final java.util.List<String> PUSH_SERVICE_DOMAINS = java.util.List.of(
            "fcm.googleapis.com", "android.googleapis.com", // Chrome, Android, Opera, Samsung Internet
            "push.apple.com",                               // Safari en iOS y macOS
            "push.services.mozilla.com",                    // Firefox
            "notify.windows.com");                          // Edge

    private static String validKey(String key) {
        if (key == null || key.isBlank() || key.length() > MAX_KEY_LENGTH) {
            throw BusinessException.badRequest("Suscripción push no válida.");
        }
        try {
            WebPushSender.b64(key);
        } catch (IllegalArgumentException e) {
            throw BusinessException.badRequest("Suscripción push no válida.");
        }
        return key.trim();
    }
}
