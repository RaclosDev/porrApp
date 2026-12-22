package app.porrapp.service.admin;

import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PushDeliveryRetryRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.PushMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * Comprueba una vez al día, en los datos reales, que lo que la app hace sola ha pasado de verdad, y avisa
 * al administrador de porrApp de lo que no.
 *
 * <p>Son fallos que no dan error a nadie: un resultado que no llega, unos puntos que no se reparten, un
 * móvil que ya no enseña los avisos o una tarea que ha dejado de ejecutarse. Sin esto solo se descubren
 * cuando alguien se queja.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class SilentFailureWatchdog {

    static final String PANEL_URL = "/gestion-7k2q";
    /** Los avisos con acuse de estos días; el último no cuenta hasta pasado el margen. */
    static final Duration RECEIPT_WINDOW = Duration.ofDays(7);
    static final Duration RECEIPT_SETTLE = Duration.ofHours(1);
    /** Con menos avisos sin confirmar puede ser solo un móvil apagado. */
    static final int MIN_UNCONFIRMED = 3;
    /** Lo anterior ya se avisó en su día: repetirlo siempre taparía lo nuevo. */
    static final Duration MATCH_WINDOW = Duration.ofDays(14);
    /** Ningún partido de los deportes de la app dura tanto. */
    static final Duration MATCH_OVERDUE = Duration.ofHours(6);
    /** La clasificación de un Gran Premio puede tardar horas en estar completa. */
    static final Duration SCORING_OVERDUE = Duration.ofHours(12);
    /** Todas las tareas vigiladas se repiten cada cuarto de hora o menos. */
    static final Duration JOB_IDLE = Duration.ofHours(2);
    /** La copia es diaria; las dos horas de más cubren lo que GitHub retrasa las tareas programadas. */
    static final Duration BACKUP_STALE = Duration.ofHours(26);
    /** Una consulta suelta a GitHub puede fallar (tiene un cupo por IP compartida) sin que la copia esté mal. */
    static final int MAX_UNREADABLE_BACKUP_CHECKS = 2;
    private static final int MAX_NAMES = 5;

    /**
     * Tareas que se repiten todo el día, por el nombre de su {@code @SchedulerLock}, con el que entiende quien lee la
     * alarma. Solo se pregunta por estas: la fila que deja en {@code shedlock} una tarea renombrada no cuenta.
     */
    static final Map<String, String> JOBS = jobs();

    private final EditionRepository editions;
    private final MatchRepository matches;
    private final MatchPredictionRepository matchPredictions;
    private final PushDeliveryRetryRepository deliveries;
    private final UserAccountRepository users;
    private final SchedulerLockReader locks;
    private final AdminAlertSender alerts;
    private final BackupStatusReader backups;

    /** Comprobaciones seguidas en las que no se ha podido saber nada de la copia. */
    private int unreadableBackupChecks;

    @Scheduled(cron = "0 5 10 * * *", zone = "Europe/Madrid")
    @SchedulerLock(name = "silentFailureWatchdog", lockAtMostFor = "PT10M")
    public void checkDaily() {
        try {
            check(Instant.now());
        } catch (RuntimeException e) {
            log.error("No se pudo hacer la comprobación diaria de fallos silenciosos", e);
        }
    }

    /** @return lo que no ha ido como debía, una frase por hallazgo */
    List<String> check(Instant now) {
        List<String> findings = new ArrayList<>();
        look(findings, "los partidos sin cerrar", () -> unclosedMatches(now));
        look(findings, "las predicciones sin puntuar", () -> unscoredPredictions(now));
        look(findings, "los avisos sin confirmar", () -> unconfirmedDevices(now));
        look(findings, "las tareas programadas", this::idleJobs);
        look(findings, "las copias de seguridad", () -> staleBackup(now));
        if (findings.isEmpty()) return findings;

        log.warn("Comprobación diaria: {}", findings);
        alerts.alert(new PushMessage("Algo no va como debería", String.join("\n", findings), PANEL_URL,
                "admin-silent-failures"), now);
        return findings;
    }

    /** Una comprobación que falla no esconde las demás: también es un hallazgo. */
    private static void look(List<String> findings, String what, Supplier<String> check) {
        try {
            String finding = check.get();
            if (finding != null) findings.add(finding);
        } catch (RuntimeException e) {
            log.error("No se pudieron comprobar {}", what, e);
            findings.add("No se pudieron comprobar " + what + ".");
        }
    }

    private String unclosedMatches(Instant now) {
        List<Long> inUse = editions.findCompetitionIdsInUse();
        if (inUse.isEmpty()) return null;
        long count = matches.countStartedAndNotClosed(inUse, now.minus(MATCH_WINDOW), now.minus(MATCH_OVERDUE));
        if (count == 0) return null;
        return count == 1
                ? "1 partido de una liga empezó hace más de 6 horas y sigue sin cerrar."
                : count + " partidos de ligas empezaron hace más de 6 horas y siguen sin cerrar.";
    }

    private String unscoredPredictions(Instant now) {
        long count = matchPredictions.countUnscoredOfFinishedMatches(now.minus(MATCH_WINDOW),
                now.minus(SCORING_OVERDUE));
        if (count == 0) return null;
        return count == 1
                ? "1 predicción de un partido terminado sigue sin puntos."
                : count + " predicciones de partidos terminados siguen sin puntos.";
    }

    private String unconfirmedDevices(Instant now) {
        List<Long> affected = deliveries.findUserIdsWithoutAnyReceipt(now.minus(RECEIPT_WINDOW),
                now.minus(RECEIPT_SETTLE), MIN_UNCONFIRMED);
        if (affected.isEmpty()) return null;
        List<String> names = users.findAllById(affected).stream()
                .map(UserAccount::getParticipantName)
                .sorted()
                .toList();
        String shown = names.stream().limit(MAX_NAMES).collect(Collectors.joining(", "));
        if (names.size() > MAX_NAMES) shown += " y " + (names.size() - MAX_NAMES) + " más";
        return shown + (names.size() == 1 ? " no confirma" : " no confirman")
                + " ningún aviso desde hace 7 días: se dan por entregados y su móvil no los enseña.";
    }

    private String idleJobs() {
        List<String> idle = locks.idleFor(JOBS.keySet(), JOB_IDLE);
        if (idle.isEmpty()) return null;
        return "Llevan más de 2 horas sin ejecutarse: "
                + idle.stream().map(name -> JOBS.getOrDefault(name, name)).collect(Collectors.joining(", ")) + ".";
    }

    private String staleBackup(Instant now) {
        if (!backups.enabled()) return null;
        Optional<Instant> last;
        try {
            last = backups.lastSuccess();
        } catch (IOException e) {
            unreadableBackupChecks++;
            log.warn("No se pudo consultar la última copia de seguridad ({} seguidas): {}", unreadableBackupChecks,
                    e.getMessage());
            return unreadableBackupChecks < MAX_UNREADABLE_BACKUP_CHECKS ? null
                    : "No se ha podido comprobar la copia de seguridad en las últimas " + unreadableBackupChecks
                            + " revisiones.";
        }
        unreadableBackupChecks = 0;
        if (last.isEmpty()) return "No hay ninguna copia de seguridad correcta de la base de datos.";
        Duration age = Duration.between(last.get(), now);
        if (age.compareTo(BACKUP_STALE) <= 0) return null;
        return "La última copia de seguridad correcta es de hace "
                + (age.toHours() < 48 ? age.toHours() + " horas." : age.toDays() + " días.");
    }

    private static Map<String, String> jobs() {
        Map<String, String> jobs = new LinkedHashMap<>();
        jobs.put("fullSync", "sincronización de resultados");
        jobs.put("liveSync", "marcadores en directo");
        jobs.put("matchReminders", "recordatorios de predicción");
        jobs.put("knockoutReminders", "recordatorios de eliminatorias");
        jobs.put("survivorReminders", "recordatorios de superviviente");
        jobs.put("matchdayFinishedAlerts", "avisos de fin de jornada");
        jobs.put("pushDeliveryRetries", "reintentos de avisos");
        return java.util.Collections.unmodifiableMap(jobs);
    }
}
