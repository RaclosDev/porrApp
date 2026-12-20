package app.porrapp.service.admin;

import app.porrapp.model.PushSubscription;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.service.notification.EmailSender;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.util.HtmlUtils;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Hace llegar una alarma al administrador de porrApp por dos caminos: notificación y correo.
 *
 * <p>Van los dos siempre. Una alarma que solo viaja por notificación no sirve justo cuando lo que falla
 * son las notificaciones, y el correo no depende de ningún dispositivo.
 */
@Slf4j
@Component
public class AdminAlertSender {

    static final int TTL_SECONDS = 24 * 60 * 60;

    private final AdminAccess access;
    private final PushSubscriptionRepository subscriptionRepository;
    private final WebPushSender sender;
    private final EmailSender emailSender;
    private final ObjectMapper objectMapper;
    private final PushNotificationLogService notificationLog;
    private final String baseUrl;

    public AdminAlertSender(AdminAccess access, PushSubscriptionRepository subscriptionRepository,
                            WebPushSender sender, EmailSender emailSender, ObjectMapper objectMapper,
                            PushNotificationLogService notificationLog,
                            @Value("${app.public-base-url:https://porrapp.app}") String baseUrl) {
        this.access = access;
        this.subscriptionRepository = subscriptionRepository;
        this.sender = sender;
        this.emailSender = emailSender;
        this.objectMapper = objectMapper;
        this.notificationLog = notificationLog;
        this.baseUrl = baseUrl.replaceFirst("/+$", "");
    }

    /**
     * Un fallo en un camino no impide el otro.
     *
     * @return caminos por los que ha salido la alarma (0, 1 o 2)
     */
    public int alert(PushMessage message, Instant now) {
        int channels = 0;
        try {
            if (push(message, now)) channels++;
        } catch (RuntimeException e) {
            log.error("No se pudo mandar por notificación la alarma «{}»", message.title(), e);
        }
        try {
            if (email(message)) channels++;
        } catch (RuntimeException e) {
            log.error("No se pudo mandar por correo la alarma «{}»", message.title(), e);
        }
        if (channels == 0) {
            // Queda al menos en Sentry: es lo único que alguien puede llegar a ver.
            log.error("La alarma «{}» no ha salido por ningún camino: {}", message.title(), message.body());
        }
        return channels;
    }

    private boolean push(PushMessage message, Instant now) {
        if (!sender.isEnabled()) return false;
        List<Long> admins = access.adminUserIds();
        if (admins.isEmpty()) return false;
        String payload = message.toJson(objectMapper);
        Set<Long> reached = new HashSet<>();
        boolean queued = false;
        for (PushSubscription device : subscriptionRepository.findByUserIdIn(admins)) {
            Long userId = device.getUser().getId();
            WebPushSender.Result result = sender.send(device.getEndpoint(), device.getP256dh(), device.getAuth(),
                    payload, TTL_SECONDS, userId);
            if (result == WebPushSender.Result.SENT) reached.add(userId);
            if (result == WebPushSender.Result.QUEUED) queued = true;
            if (result == WebPushSender.Result.GONE) subscriptionRepository.deleteByEndpoint(device.getEndpoint());
        }
        reached.forEach(userId -> notificationLog.record(userId, message, now));
        return !reached.isEmpty() || queued;
    }

    private boolean email(PushMessage message) {
        if (!emailSender.enabled()) return false;
        List<String> addresses = access.adminAddresses();
        String link = baseUrl + message.url();
        String text = message.body() + "\n\n" + link + "\n\nPorrApp\n";
        String html = "<p>" + HtmlUtils.htmlEscape(message.body(), "UTF-8").replace("\n", "<br>")
                + "</p><p><a href=\"" + HtmlUtils.htmlEscape(link, "UTF-8") + "\">Abrir el panel</a></p>";
        addresses.forEach(to -> emailSender.send(
                new EmailSender.Email(to, "PorrApp: " + message.title(), text, html)));
        return !addresses.isEmpty();
    }
}
