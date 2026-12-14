package app.porrapp.service.league;

import app.porrapp.model.PushSubscription;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * Entrega un aviso de liga a los dispositivos de sus destinatarios. Quién lo recibe, según su
 * preferencia, lo decide cada avisador: el de porras, el de póker y el de juegos de mesa.
 */
@Component
@RequiredArgsConstructor
class LeaguePushDelivery {

    /** Si el dispositivo está apagado más de un día, el aviso ya no interesa. */
    static final int TTL_SECONDS = 24 * 60 * 60;

    private final PushSubscriptionRepository subscriptionRepository;
    private final WebPushSender sender;
    private final ObjectMapper objectMapper;
    private final PushNotificationLogService notificationLog;

    boolean isEnabled() {
        return sender.isEnabled();
    }

    /** @return usuarios a los que ha llegado el aviso en al menos un dispositivo */
    int deliver(Set<Long> recipients, PushMessage message) {
        return deliver(recipients, message, TTL_SECONDS);
    }

    /** @return usuarios a los que ha llegado el aviso en al menos un dispositivo */
    int deliver(Set<Long> recipients, PushMessage message, int ttlSeconds) {
        String payload = message.toJson(objectMapper);
        Map<Long, Boolean> delivered = new LinkedHashMap<>();
        for (PushSubscription device : subscriptionRepository.findByUserIdIn(recipients)) {
            Long userId = device.getUser().getId();
            if (!recipients.contains(userId)) continue;
            WebPushSender.Result result = sender.send(device.getEndpoint(), device.getP256dh(), device.getAuth(),
                    payload, ttlSeconds, device.getUser().getId());
            if (result == WebPushSender.Result.SENT) delivered.put(userId, true);
            if (result == WebPushSender.Result.GONE) subscriptionRepository.deleteByEndpoint(device.getEndpoint());
        }
        Instant now = Instant.now();
        delivered.keySet().forEach(userId -> notificationLog.record(userId, message, now));
        return delivered.size();
    }
}
