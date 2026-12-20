package app.porrapp.service.admin;

import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushDeviceStateRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.PushMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.stream.Collectors;

/**
 * Vigila que nadie se quede sin avisos sin que se note: una vez al día busca las cuentas que tienen los
 * avisos permitidos en su dispositivo y ninguno registrado en el servidor, lo deja en el log y avisa al
 * administrador de porrApp.
 *
 * <p>Un dispositivo se da de baja cuando su servicio push lo da por caducado, y lo normal es que se vuelva
 * a registrar solo la próxima vez que se abre la app. Si no lo hace, la persona ve los avisos activados y
 * no recibe ninguno: en diciembre de 2026 pasó con un móvil de la app de Android y tardó 18 días en saberse.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class PushCoverageWatchdog {

    static final String PANEL_URL = "/gestion-7k2q";
    /**
     * Cuentan los dispositivos vistos en estos días. Tiene que ser largo: quien pierde su dispositivo y no
     * abre la app es justo quien se queda sin el recordatorio de predecir, y solo se arregla al abrirla.
     * Mientras siga así, el aviso al administrador se repite cada día.
     */
    static final Duration WINDOW = Duration.ofDays(14);
    /** Margen para que quien acaba de entrar termine de registrarse. */
    static final Duration SETTLE = Duration.ofHours(1);
    private static final int MAX_NAMES = 5;

    private final PushDeviceStateRepository deviceStates;
    private final UserAccountRepository users;
    private final AdminAlertSender alerts;

    @Scheduled(cron = "0 0 10 * * *", zone = "Europe/Madrid")
    @SchedulerLock(name = "pushCoverageWatchdog", lockAtMostFor = "PT10M")
    public void checkDaily() {
        try {
            check(Instant.now());
        } catch (RuntimeException e) {
            log.error("No se pudo comprobar quién se ha quedado sin dispositivo de avisos", e);
        }
    }

    /** @return cuentas con los avisos permitidos y sin ningún dispositivo registrado */
    List<Long> check(Instant now) {
        List<Long> affected = deviceStates.findUserIdsAllowedWithoutDevice(now.minus(WINDOW), now.minus(SETTLE));
        if (affected.isEmpty()) return affected;
        log.warn("Usuarios con los avisos permitidos y sin ningún dispositivo registrado: {}", affected);
        alerts.alert(message(users.findAllById(affected).stream()
                .map(UserAccount::getParticipantName)
                .sorted()
                .toList()), now);
        return affected;
    }

    static PushMessage message(List<String> names) {
        String shown = names.stream().limit(MAX_NAMES).collect(Collectors.joining(", "));
        if (names.size() > MAX_NAMES) shown += " y " + (names.size() - MAX_NAMES) + " más";
        String body = names.size() == 1
                ? shown + " tiene los avisos permitidos pero ningún dispositivo registrado: no le llega nada."
                : shown + " tienen los avisos permitidos pero ningún dispositivo registrado: no les llega nada.";
        return new PushMessage("Avisos que no llegan", body, PANEL_URL, "admin-push-coverage");
    }
}
