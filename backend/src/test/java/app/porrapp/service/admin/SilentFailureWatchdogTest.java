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

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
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
    private final SilentFailureWatchdog watchdog = new SilentFailureWatchdog(editions, matches, matchPredictions,
            deliveries, users, locks, alerts);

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
