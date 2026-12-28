package app.porrapp.service.admin;

import app.porrapp.dto.AdminAnnouncementRequest;
import app.porrapp.dto.AdminAnnouncementResult;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.service.notification.FcmSender;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;

/**
 * Avisos push que el administrador manda a mano a los miembros de una o varias ligas.
 * <p>
 * No dependen de las preferencias de avisos de cada usuario (recordatorios, nuevos miembros, fin de
 * jornada): son de otra clase, se mandan de tarde en tarde y solo llegan a quien tiene activados los
 * avisos push en algún dispositivo, que es el consentimiento que se pide. Quien esté en varias de
 * las ligas elegidas lo recibe una sola vez por dispositivo.
 * <p>
 * El límite de envíos se lleva en memoria: producción tiene una sola réplica.
 * <p>
 * Los envíos salen en paralelo (como mucho {@link #PARALLEL_SENDS} a la vez) y la petición espera como
 * mucho {@link #SEND_BUDGET} en total: con un servicio push sin contestar, enviar uno a uno dejaba el
 * hilo de la petición ocupado hasta 15 s por dispositivo. Los envíos que no han terminado al agotarse el
 * tiempo no se cancelan (acaban solos, y si fallan se reintentan como cualquier otro aviso) y se cuentan
 * como «en reintento».
 */
@Slf4j
@Service
public class AdminAnnouncementService {

    public static final int MAX_TITLE = 60;
    public static final int MAX_BODY = 240;
    public static final int MAX_LEAGUES = 20;
    public static final int MAX_PATH = 120;
    /** Solo rutas de la propia app; de parámetros, solo la liga a la que se invita (la del aviso la añade el servidor). */
    private static final Pattern APP_PATH = Pattern.compile("/(?:[a-z0-9-]+/)*[a-z0-9-]+(?:\\?liga=[A-Za-z0-9]{6,12})?");
    static final int MAX_SENDS_PER_WINDOW = 5;
    static final Duration WINDOW = Duration.ofHours(1);
    /** Si el dispositivo está apagado más de un día, el aviso ya no interesa. */
    static final int TTL_SECONDS = 24 * 60 * 60;
    /** Envíos a la vez: pocos, porque cada fallo abre una transacción corta para la cola de reintentos. */
    static final int PARALLEL_SENDS = 6;
    /** Lo máximo que espera la petición a que acaben los envíos (un envío colgado tarda hasta 15 s). */
    static final Duration SEND_BUDGET = Duration.ofSeconds(20);

    private final LeagueRepository leagueRepository;
    private final MembershipRepository membershipRepository;
    private final PushSubscriptionRepository subscriptionRepository;
    private final WebPushSender sender;
    private final ObjectMapper objectMapper;
    private final PushNotificationLogService notificationLog;
    private final Clock clock;
    private final ExecutorService executor;
    private final Duration sendBudget;
    private final Map<String, Deque<Instant>> recentSends = new ConcurrentHashMap<>();

    @Autowired
    public AdminAnnouncementService(LeagueRepository leagueRepository, MembershipRepository membershipRepository,
                                    PushSubscriptionRepository subscriptionRepository, WebPushSender sender,
                                    ObjectMapper objectMapper, PushNotificationLogService notificationLog) {
        this(leagueRepository, membershipRepository, subscriptionRepository, sender, objectMapper, notificationLog,
                Clock.systemUTC());
    }

    AdminAnnouncementService(LeagueRepository leagueRepository, MembershipRepository membershipRepository,
                             PushSubscriptionRepository subscriptionRepository, WebPushSender sender,
                             ObjectMapper objectMapper, PushNotificationLogService notificationLog, Clock clock) {
        this(leagueRepository, membershipRepository, subscriptionRepository, sender, objectMapper, notificationLog,
                clock, newExecutor(), SEND_BUDGET);
    }

    AdminAnnouncementService(LeagueRepository leagueRepository, MembershipRepository membershipRepository,
                             PushSubscriptionRepository subscriptionRepository, WebPushSender sender,
                             ObjectMapper objectMapper, PushNotificationLogService notificationLog, Clock clock,
                             ExecutorService executor, Duration sendBudget) {
        this.leagueRepository = leagueRepository;
        this.membershipRepository = membershipRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.sender = sender;
        this.objectMapper = objectMapper;
        this.notificationLog = notificationLog;
        this.clock = clock;
        this.executor = executor;
        this.sendBudget = sendBudget;
    }

    private static ExecutorService newExecutor() {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(PARALLEL_SENDS, PARALLEL_SENDS, 30, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>(), runnable -> {
                    Thread thread = new Thread(runnable, "admin-announcement");
                    thread.setDaemon(true);
                    return thread;
                });
        pool.allowCoreThreadTimeOut(true);
        return pool;
    }

    @PreDestroy
    void shutdown() {
        executor.shutdown();
    }

    /** Manda el aviso; {@code adminEmail} ya debe estar comprobado como administrador. */
    public AdminAnnouncementResult send(String adminEmail, AdminAnnouncementRequest request) {
        if (request == null) throw BusinessException.badRequest("Faltan los datos del aviso.");
        String title = clean(request.title(), MAX_TITLE, false, "El título");
        String body = clean(request.body(), MAX_BODY, true, "El texto");
        boolean androidOnly = Boolean.TRUE.equals(request.androidOnly());
        Set<Long> leagueIds = leagueIds(request.leagueIds(), androidOnly);
        String path = path(request.path());
        if (!sender.isEnabled()) {
            throw BusinessException.conflict("Los avisos push no están configurados en el servidor.");
        }
        List<League> leagues = leagueRepository.findAllById(leagueIds);
        if (leagues.size() != leagueIds.size()) throw BusinessException.badRequest("Alguna de las ligas ya no existe.");

        Instant now = clock.instant();
        reserveSend(adminEmail, now);

        // Quien está en varias de las ligas recibe un solo aviso, que abre la primera de ellas.
        Map<Long, Long> leagueOf = new HashMap<>();
        for (League league : leagues) {
            membershipRepository.findByLeagueId(league.getId()).stream()
                    .map(Membership::getUser)
                    .filter(Objects::nonNull)
                    .map(UserAccount::getId)
                    .filter(Objects::nonNull)
                    .forEach(userId -> leagueOf.putIfAbsent(userId, league.getId()));
        }
        List<PushSubscription> devices;
        if (leagueIds.isEmpty()) {
            devices = subscriptionRepository.findAndroidAppDevices();
            devices.forEach(device -> leagueOf.put(device.getUser().getId(), null));
        } else {
            devices = leagueOf.isEmpty() ? List.of() : subscriptionRepository.findByUserIdIn(leagueOf.keySet());
            if (androidOnly) {
                devices = devices.stream().filter(device -> FcmSender.isNativeEndpoint(device.getEndpoint())).toList();
            }
        }
        Set<Long> recipients = leagueOf.keySet();
        String tag = "admin-announcement-" + now.toEpochMilli();
        // Sin destino se abre el inicio, como siempre; con destino, esa pantalla en la liga del aviso.
        Map<Long, PushMessage> messages = new HashMap<>();
        Map<Long, String> payloads = new HashMap<>();
        leagueOf.forEach((userId, leagueId) -> {
            PushMessage message = new PushMessage(title, body, url(path, leagueId), tag);
            messages.put(userId, message);
            payloads.put(userId, message.toJson(objectMapper));
        });
        int sent = 0;
        int retrying = 0;
        int failed = 0;
        Set<Long> reached = new HashSet<>();
        List<Delivery> deliveries = new ArrayList<>();
        for (PushSubscription device : devices) {
            Long userId = device.getUser().getId();
            if (!recipients.contains(userId)) continue;
            String endpoint = device.getEndpoint();
            String p256dh = device.getP256dh();
            String auth = device.getAuth();
            String payload = payloads.get(userId);
            deliveries.add(new Delivery(userId,
                    CompletableFuture.supplyAsync(() -> deliver(endpoint, p256dh, auth, payload, userId), executor)));
        }
        awaitDeliveries(deliveries);
        int pending = 0;
        for (Delivery delivery : deliveries) {
            if (!delivery.result().isDone()) {
                pending++;
                retrying++;
                continue;
            }
            switch (delivery.result().join()) {
                case SENT -> {
                    sent++;
                    reached.add(delivery.userId());
                }
                case QUEUED -> retrying++;
                case GONE, FAILED, REJECTED -> failed++;
            }
        }
        reached.forEach(userId -> notificationLog.record(userId, messages.get(userId), now));
        log.info("Aviso del administrador a {} ligas: {} miembros, {} dispositivos, {} enviados, {} en reintento "
                        + "(de ellos {} sin terminar al agotarse el tiempo), {} fallidos",
                leagues.size(), recipients.size(), sent + retrying + failed, sent, retrying, pending, failed);
        return new AdminAnnouncementResult(leagues.size(), recipients.size(), sent + retrying + failed, sent, retrying,
                failed);
    }

    private record Delivery(Long userId, CompletableFuture<WebPushSender.Result> result) {
    }

    /** Un envío; en un hilo del ejecutor. Un dispositivo caducado se borra aquí mismo. */
    private WebPushSender.Result deliver(String endpoint, String p256dh, String auth, String payload, Long userId) {
        try {
            WebPushSender.Result result = sender.send(endpoint, p256dh, auth, payload, TTL_SECONDS, userId);
            if (result == WebPushSender.Result.GONE) subscriptionRepository.deleteByEndpoint(endpoint);
            return result;
        } catch (RuntimeException e) {
            log.warn("No se pudo enviar el aviso del administrador a un dispositivo del usuario {}: {}", userId,
                    e.getMessage());
            return WebPushSender.Result.FAILED;
        }
    }

    /** Espera a que terminen todos los envíos, como mucho {@link #sendBudget}. */
    private void awaitDeliveries(List<Delivery> deliveries) {
        if (deliveries.isEmpty()) return;
        try {
            CompletableFuture.allOf(deliveries.stream().map(Delivery::result).toArray(CompletableFuture[]::new))
                    .get(sendBudget.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            log.warn("El aviso del administrador sigue enviándose a algunos dispositivos tras {} s; se responde ya.",
                    sendBudget.toSeconds());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException e) {
            // deliver() no lanza: cualquier fallo ya se ha contado como fallido.
            log.warn("Fallo inesperado al enviar el aviso del administrador: {}", e.getMessage());
        }
    }

    /** Cuenta el envío si quedan en la ventana; si no, 429. */
    private void reserveSend(String adminEmail, Instant now) {
        String key = adminEmail == null ? "" : adminEmail.trim().toLowerCase(Locale.ROOT);
        Deque<Instant> sends = recentSends.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (sends) {
            while (!sends.isEmpty() && !sends.peekFirst().isAfter(now.minus(WINDOW))) sends.pollFirst();
            if (sends.size() >= MAX_SENDS_PER_WINDOW) {
                throw new BusinessException(HttpStatus.TOO_MANY_REQUESTS,
                        "Has enviado " + MAX_SENDS_PER_WINDOW + " avisos en la última hora. Espera un poco antes de mandar otro.");
            }
            sends.addLast(now);
        }
    }

    private static Set<Long> leagueIds(List<Long> ids, boolean optional) {
        Set<Long> unique = new LinkedHashSet<>();
        if (ids != null) ids.stream().filter(Objects::nonNull).forEach(unique::add);
        if (unique.isEmpty() && !optional) throw BusinessException.badRequest("Elige al menos una liga.");
        if (unique.size() > MAX_LEAGUES) {
            throw BusinessException.badRequest("Como mucho " + MAX_LEAGUES + " ligas por aviso.");
        }
        return unique;
    }

    /** Pantalla que abre el aviso: {@code null} si no se pide ninguna. */
    private static String path(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String path = raw.trim();
        if (path.length() > MAX_PATH || !APP_PATH.matcher(path).matches()) {
            throw BusinessException.badRequest("El destino del aviso no es una pantalla de la app.");
        }
        return path;
    }

    private static String url(String path, Long leagueId) {
        if (path == null) return "/";
        return leagueId == null || path.contains("?") ? path : path + "?group=" + leagueId;
    }

    /** Recorta espacios, quita caracteres de control (salvo saltos de línea en el texto) y comprueba la longitud. */
    static String clean(String value, int max, boolean multiline, String field) {
        String text = value == null ? "" : value.strip();
        StringBuilder out = new StringBuilder(text.length());
        text.codePoints().forEach(cp -> {
            if (cp == 13) return; // retorno de carro de los saltos de línea de Windows
            if (cp == '\n' && multiline) out.append('\n');
            else if (Character.isISOControl(cp)) out.append(' ');
            else out.appendCodePoint(cp);
        });
        String result = out.toString().replaceAll("\n{3,}", "\n\n").strip();
        if (result.isEmpty()) throw BusinessException.badRequest(field + " no puede estar vacío.");
        if (result.codePointCount(0, result.length()) > max) {
            throw BusinessException.badRequest(field + " admite como mucho " + max + " caracteres.");
        }
        return result;
    }
}
