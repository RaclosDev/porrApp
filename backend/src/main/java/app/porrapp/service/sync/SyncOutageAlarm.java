package app.porrapp.service.sync;

import app.porrapp.service.admin.AdminAlertSender;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.util.AppTime;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * Avisa al administrador de porrApp cuando ESPN (u otro proveedor) deja de dar los resultados de una competición.
 *
 * <p>Un fallo suelto se arregla solo en la pasada siguiente; {@link #FAILED_PASSES} seguidos de la misma competición
 * son marcadores y puntos parados. Sale una alarma por incidencia, aunque después caigan más competiciones, y otra
 * cuando todas vuelven a responder. La cuenta está en memoria: un despliegue la empieza de cero.
 */
@Slf4j
@Component
@RequiredArgsConstructor
class SyncOutageAlarm {

    /** Con una pasada completa cada 15 minutos, media hora larga desde el primer fallo. */
    static final int FAILED_PASSES = 3;
    static final String PANEL_URL = "/gestion-7k2q";
    private static final int MAX_NAMES = 5;
    private static final DateTimeFormatter HOUR = DateTimeFormatter.ofPattern("HH:mm").withZone(AppTime.ZONE);

    private final AdminAlertSender alerts;

    private record Failing(Instant since, int passes) {
    }

    private final Map<String, Failing> failing = new TreeMap<>();
    private boolean alerted;

    /**
     * Apunta cómo ha ido una pasada completa.
     *
     * @param unreachable competiciones de las que el proveedor no ha dado ningún dato
     */
    synchronized void passFinished(Collection<String> unreachable, Instant now) {
        failing.keySet().retainAll(unreachable);
        unreachable.forEach(name -> failing.merge(name, new Failing(now, 1),
                (previous, first) -> new Failing(previous.since(), previous.passes() + 1)));

        List<String> down = failing.entrySet().stream()
                .filter(entry -> entry.getValue().passes() >= FAILED_PASSES)
                .map(Map.Entry::getKey)
                .toList();
        if (!alerted && !down.isEmpty()) {
            alerted = true;
            Instant since = down.stream().map(name -> failing.get(name).since()).min(Instant::compareTo).orElse(now);
            log.error("Sin datos del proveedor en {} pasadas seguidas: {}", FAILED_PASSES, down);
            send("No llegan resultados", "Desde las " + HOUR.format(since) + " no hay datos de " + names(down)
                    + ". Sus marcadores y puntos están parados.", now);
        } else if (alerted && failing.isEmpty()) {
            alerted = false;
            log.info("El proveedor vuelve a dar datos de todas las competiciones.");
            send("Vuelven a llegar los resultados", "Todas las competiciones se sincronizan otra vez.", now);
        }
    }

    /** Un fallo al avisar no puede cortar la sincronización. */
    private void send(String title, String body, Instant now) {
        try {
            alerts.alert(new PushMessage(title, body, PANEL_URL, "admin-sync-outage"), now);
        } catch (RuntimeException e) {
            log.error("No se pudo mandar la alarma «{}»", title, e);
        }
    }

    private static String names(List<String> down) {
        String shown = down.stream().limit(MAX_NAMES).collect(Collectors.joining(", "));
        return down.size() > MAX_NAMES ? shown + " y " + (down.size() - MAX_NAMES) + " más" : shown;
    }
}
