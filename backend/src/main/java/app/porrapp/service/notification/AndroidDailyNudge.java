package app.porrapp.service.notification;

import app.porrapp.model.PushSubscription;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.util.AppTime;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;

/**
 * Invita cada día a abrir la app de Android a quien la tiene y aún no la ha abierto ese día: a la hora de
 * comer y, si sigue sin abrirla, otra vez por la noche. Google pide que los probadores usen la app a diario
 * para dejar publicarla en Play; conseguido eso, se apaga con {@code ANDROID_DAILY_NUDGE_ENABLED=false}.
 *
 * <p>Va solo al móvil con la app (nunca al navegador ni por correo) y respeta a quien ha quitado los
 * recordatorios.
 */
@Slf4j
@Service
public class AndroidDailyNudge {

    static final PushMessage LUNCH = new PushMessage("¿Un vistazo a PorrApp?",
            "Entra un momento hoy: nos ayudas a publicarla en Google Play.", "/", "android-daily");
    static final PushMessage EVENING = new PushMessage("Hoy aún no has abierto la app",
            "Con abrirla un momento ya nos ayudas a publicarla en Google Play.", "/", "android-daily");
    /** Un móvil apagado lo recibe al encenderse, pero no después del siguiente aviso ni de madrugada. */
    static final Duration LUNCH_TTL = Duration.ofHours(5);
    static final Duration EVENING_TTL = Duration.ofHours(3);

    /** El día empieza a las cinco: quien abre la app pasada la medianoche está acabando el día anterior. */
    static final LocalTime DAY_START = LocalTime.of(5, 0);

    private final UserAccountRepository users;
    private final ReminderDelivery delivery;
    private final boolean enabled;

    public AndroidDailyNudge(UserAccountRepository users, ReminderDelivery delivery,
                             @Value("${app.android-daily-nudge.enabled:${ANDROID_DAILY_NUDGE_ENABLED:true}}") boolean enabled) {
        this.users = users;
        this.delivery = delivery;
        this.enabled = enabled;
    }

    @Scheduled(cron = "0 30 14 * * *", zone = "Europe/Madrid")
    @SchedulerLock(name = "androidDailyNudgeLunch", lockAtMostFor = "PT10M", lockAtLeastFor = "PT1M")
    public void atLunch() {
        run(LUNCH, LUNCH_TTL);
    }

    @Scheduled(cron = "0 30 20 * * *", zone = "Europe/Madrid")
    @SchedulerLock(name = "androidDailyNudgeEvening", lockAtMostFor = "PT10M", lockAtLeastFor = "PT1M")
    public void inTheEvening() {
        run(EVENING, EVENING_TTL);
    }

    private void run(PushMessage message, Duration ttl) {
        if (!enabled || !delivery.enabled()) return;
        try {
            int sent = send(message, ttl, Instant.now());
            if (sent > 0) log.info("Aviso diario de la app de Android enviado a {} usuarios", sent);
        } catch (RuntimeException e) {
            log.error("Fallo al enviar el aviso diario de la app de Android", e);
        }
    }

    /** @return usuarios a los que se ha entregado */
    int send(PushMessage message, Duration ttl, Instant now) {
        Instant today = now.atZone(AppTime.ZONE).toLocalDate().atTime(DAY_START).atZone(AppTime.ZONE).toInstant();
        List<Long> unopened = users.findIdsWithAndroidAppUnopenedSince(today);
        if (unopened.isEmpty()) return 0;
        Map<Long, List<PushSubscription>> devices = delivery.devicesOf(unopened);
        int delivered = 0;
        for (Long userId : unopened) {
            List<PushSubscription> phones = devices.getOrDefault(userId, List.of()).stream()
                    .filter(device -> FcmSender.isNativeEndpoint(device.getEndpoint())).toList();
            if (phones.isEmpty()) continue;
            try {
                if (delivery.deliverToDevices(userId, phones, message, (int) ttl.toSeconds(), now).delivered()) delivered++;
            } catch (RuntimeException e) {
                log.error("No se pudo mandar el aviso diario de la app al usuario {}", userId, e);
            }
        }
        return delivered;
    }
}
