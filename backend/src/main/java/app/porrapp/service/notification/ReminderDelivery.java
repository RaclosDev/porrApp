package app.porrapp.service.notification;

import app.porrapp.model.PushSubscription;
import app.porrapp.repository.PushSubscriptionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Entrega un aviso a una persona: a todos sus dispositivos y, si ninguno lo recibe (nunca tuvo, o todos han
 * caducado), por correo ({@link ReminderEmailChannel}). Un fallo temporal de un dispositivo no cuenta como
 * «ninguno lo recibe»: se reintenta en la siguiente pasada.
 */
@Component
@RequiredArgsConstructor
public class ReminderDelivery {

    /** Cómo ha salido el aviso. */
    public enum Outcome {
        /** Lo ha recibido algún dispositivo. */
        SENT,
        /** Ningún dispositivo lo ha recibido aún, pero alguno lo tiene en cola para reintentarlo. */
        QUEUED,
        /** Ha salido por correo. */
        EMAILED,
        /** No ha salido: se reintenta en la siguiente pasada. */
        NONE;

        public boolean delivered() {
            return this != NONE;
        }

        /** Canal con el que se guarda el aviso enviado. */
        public String channel() {
            return this == EMAILED ? app.porrapp.model.MatchReminderSent.EMAIL : app.porrapp.model.MatchReminderSent.PUSH;
        }
    }

    private final PushSubscriptionRepository subscriptionRepository;
    private final WebPushSender sender;
    private final ObjectMapper objectMapper;
    private final PushNotificationLogService notificationLog;
    private final ReminderEmailChannel emails;

    /** Dispositivos de cada persona, leídos de una vez. */
    public Map<Long, List<PushSubscription>> devicesOf(Collection<Long> userIds) {
        return subscriptionRepository.findByUserIdIn(userIds).stream()
                .collect(Collectors.groupingBy(subscription -> subscription.getUser().getId()));
    }

    public Outcome deliver(Long userId, List<PushSubscription> devices, PushMessage message, int ttlSeconds,
                           Instant now) {
        return deliver(userId, devices, message, ttlSeconds, now, true);
    }

    /** Como {@link #deliver}, pero solo a los dispositivos: si ninguno lo recibe, no sale por correo. */
    public Outcome deliverToDevices(Long userId, List<PushSubscription> devices, PushMessage message, int ttlSeconds,
                                    Instant now) {
        return deliver(userId, devices, message, ttlSeconds, now, false);
    }

    private Outcome deliver(Long userId, List<PushSubscription> devices, PushMessage message, int ttlSeconds,
                            Instant now, boolean emailFallback) {
        String payload = message.toJson(objectMapper);
        boolean sent = false;
        boolean queued = false;
        int gone = 0;
        for (PushSubscription device : devices) {
            WebPushSender.Result result = sender.send(device.getEndpoint(), device.getP256dh(), device.getAuth(),
                    payload, ttlSeconds, userId);
            if (result == WebPushSender.Result.SENT) sent = true;
            if (result == WebPushSender.Result.QUEUED) queued = true;
            if (result == WebPushSender.Result.GONE) {
                subscriptionRepository.deleteByEndpoint(device.getEndpoint());
                gone++;
            }
        }
        Outcome outcome = sent ? Outcome.SENT : queued ? Outcome.QUEUED
                : emailFallback && gone == devices.size() && emails.remind(userId, message, now) ? Outcome.EMAILED : Outcome.NONE;
        if (outcome == Outcome.SENT || outcome == Outcome.EMAILED) notificationLog.record(userId, message, now);
        return outcome;
    }

    /** Si el envío de avisos está activado. */
    public boolean enabled() {
        return sender.isEnabled();
    }
}
