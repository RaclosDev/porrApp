package app.porrapp.service.admin;

import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PushDeliveryRetryRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.PushMessage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.lang.reflect.Method;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SilentFailureWatchdogTest {
    private static final Instant NOW = Instant.parse("2026-12-20T09:05:00Z");

    private final EditionRepository editions = mock(EditionRepository.class);
    private final MatchRepository matches = mock(MatchRepository.class);
    private final MatchPredictionRepository matchPredictions = mock(MatchPredictionRepository.class);
    private final PushDeliveryRetryRepository deliveries = mock(PushDeliveryRetryRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final SchedulerLockReader locks = mock(SchedulerLockReader.class);
    private final AdminAlertSender alerts = mock(AdminAlertSender.class);
    private final BackupStatusReader backups = mock(BackupStatusReader.class);
    private final SilentFailureWatchdog watchdog = new SilentFailureWatchdog(editions, matches, matchPredictions,
            deliveries, users, locks, alerts, backups);

    @BeforeEach
    void everythingIsFine() {
        when(editions.findCompetitionIdsInUse()).thenReturn(List.of(7L));
        when(matches.countStartedAndNotClosed(any(), any(), any())).thenReturn(0L);
        when(matchPredictions.countUnscoredOfFinishedMatches(any(), any())).thenReturn(0L);
        when(deliveries.findUserIdsWithoutAnyReceipt(any(), any(), anyInt())).thenReturn(List.of());
        when(locks.idleFor(any(), any())).thenReturn(List.of());
    }

    @Test
    void staysQuietWhenEverythingHappenedAsItShould() {
        assertThat(watchdog.check(NOW)).isEmpty();

        verify(matches).countStartedAndNotClosed(List.of(7L), NOW.minus(SilentFailureWatchdog.MATCH_WINDOW),
                NOW.minus(SilentFailureWatchdog.MATCH_OVERDUE));
        verify(matchPredictions).countUnscoredOfFinishedMatches(NOW.minus(SilentFailureWatchdog.MATCH_WINDOW),
                NOW.minus(SilentFailureWatchdog.SCORING_OVERDUE));
        verify(deliveries).findUserIdsWithoutAnyReceipt(NOW.minus(SilentFailureWatchdog.RECEIPT_WINDOW),
                NOW.minus(SilentFailureWatchdog.RECEIPT_SETTLE), SilentFailureWatchdog.MIN_UNCONFIRMED);
        verify(locks).idleFor(SilentFailureWatchdog.JOBS.keySet(), SilentFailureWatchdog.JOB_IDLE);
        verifyNoInteractions(alerts);
    }

    @Test
    void tellsTheAdministratorEverythingThatDidNotHappen() {
        when(matches.countStartedAndNotClosed(any(), any(), any())).thenReturn(3L);
        when(matchPredictions.countUnscoredOfFinishedMatches(any(), any())).thenReturn(1L);
        when(deliveries.findUserIdsWithoutAnyReceipt(any(), any(), anyInt())).thenReturn(List.of(10L, 11L));
        when(users.findAllById(List.of(10L, 11L))).thenReturn(List.of(
                UserAccount.builder().id(11L).participantName("Luis").build(),
                UserAccount.builder().id(10L).participantName("Ana").build()));
        when(locks.idleFor(any(), any())).thenReturn(List.of("fullSync", "matchReminders"));

        List<String> findings = watchdog.check(NOW);

        assertThat(findings).containsExactly(
                "3 partidos de ligas empezaron hace más de 6 horas y siguen sin cerrar.",
                "1 predicción de un partido terminado sigue sin puntos.",
                "Ana, Luis no confirman ningún aviso desde hace 7 días: se dan por entregados y su móvil no los enseña.",
                "Llevan más de 2 horas sin ejecutarse: sincronización de resultados, recordatorios de predicción.");
        ArgumentCaptor<PushMessage> message = ArgumentCaptor.forClass(PushMessage.class);
        verify(alerts).alert(message.capture(), eq(NOW));
        assertThat(message.getValue().title()).isEqualTo("Algo no va como debería");
        assertThat(message.getValue().body()).isEqualTo(String.join("\n", findings));
        assertThat(message.getValue().url()).isEqualTo("/gestion-7k2q");
    }

    @Test
    void usesTheSingularForOneMatchAndOnePerson() {
        when(matches.countStartedAndNotClosed(any(), any(), any())).thenReturn(1L);
        when(matchPredictions.countUnscoredOfFinishedMatches(any(), any())).thenReturn(12L);
        when(deliveries.findUserIdsWithoutAnyReceipt(any(), any(), anyInt())).thenReturn(List.of(10L));
        when(users.findAllById(List.of(10L)))
                .thenReturn(List.of(UserAccount.builder().id(10L).participantName("Ana").build()));

        assertThat(watchdog.check(NOW)).containsExactly(
                "1 partido de una liga empezó hace más de 6 horas y sigue sin cerrar.",
                "12 predicciones de partidos terminados siguen sin puntos.",
                "Ana no confirma ningún aviso desde hace 7 días: se dan por entregados y su móvil no los enseña.");
    }

    /** Con un nombre que ya no existe, la alarma sale cada día por la fila antigua y la tarea real queda sin vigilar. */
    @Test
    void watchesOnlyScheduledTasksThatExistAndRunOftenEnough() throws Exception {
        var scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(Component.class));
        Map<String, Scheduled> tasks = new HashMap<>();
        for (BeanDefinition bean : scanner.findCandidateComponents("app.porrapp")) {
            for (Method method : Class.forName(bean.getBeanClassName()).getDeclaredMethods()) {
                SchedulerLock lock = method.getAnnotation(SchedulerLock.class);
                if (lock != null) tasks.put(lock.name(), method.getAnnotation(Scheduled.class));
            }
        }

        assertThat(tasks.keySet()).containsAll(SilentFailureWatchdog.JOBS.keySet());
        // Una tarea con hora fija (cron) pasaría más de JOB_IDLE parada sin que falle nada.
        assertThat(SilentFailureWatchdog.JOBS.keySet()).allSatisfy(name ->
                assertThat(tasks.get(name).cron()).as(name).isEmpty());
    }

    @Test
    void reportsABackupOlderThanADayAndABit() throws Exception {
        when(backups.enabled()).thenReturn(true);
        when(backups.lastSuccess()).thenReturn(Optional.of(NOW.minus(Duration.ofHours(26))));
        assertThat(watchdog.check(NOW)).isEmpty();

        when(backups.lastSuccess()).thenReturn(Optional.of(NOW.minus(Duration.ofHours(27))));
        assertThat(watchdog.check(NOW))
                .containsExactly("La última copia de seguridad correcta es de hace 27 horas.");

        when(backups.lastSuccess()).thenReturn(Optional.of(NOW.minus(Duration.ofDays(8))));
        assertThat(watchdog.check(NOW)).containsExactly("La última copia de seguridad correcta es de hace 8 días.");

        when(backups.lastSuccess()).thenReturn(Optional.empty());
        assertThat(watchdog.check(NOW))
                .containsExactly("No hay ninguna copia de seguridad correcta de la base de datos.");
    }

    @Test
    void oneFailedBackupQueryIsNotAnAlarmButASecondInARowIs() throws Exception {
        when(backups.enabled()).thenReturn(true);
        when(backups.lastSuccess()).thenThrow(new IOException("GitHub respondió 403"));
        assertThat(watchdog.check(NOW)).isEmpty();
        verifyNoInteractions(alerts);
        assertThat(watchdog.check(NOW))
                .containsExactly("No se ha podido comprobar la copia de seguridad en las últimas 2 revisiones.");

        // Una consulta que contesta vuelve a empezar la cuenta.
        doReturn(Optional.of(NOW)).when(backups).lastSuccess();
        assertThat(watchdog.check(NOW)).isEmpty();
        doThrow(new IOException("sin red")).when(backups).lastSuccess();
        assertThat(watchdog.check(NOW)).isEmpty();
    }

    @Test
    void doesNotAskForMatchesWhenNoLeagueFollowsACompetition() {
        when(editions.findCompetitionIdsInUse()).thenReturn(List.of());

        assertThat(watchdog.check(NOW)).isEmpty();

        verify(matches, never()).countStartedAndNotClosed(any(), any(), any());
    }

    @Test
    void aCheckThatFailsIsReportedAndDoesNotHideTheOthers() {
        when(matches.countStartedAndNotClosed(any(), any(), any())).thenThrow(new IllegalStateException("sin base"));
        when(locks.idleFor(any(), any())).thenReturn(List.of("liveSync"));

        assertThat(watchdog.check(NOW)).containsExactly(
                "No se pudieron comprobar los partidos sin cerrar.",
                "Llevan más de 2 horas sin ejecutarse: marcadores en directo.");
        verify(alerts).alert(any(), eq(NOW));
    }
}
