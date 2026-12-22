package app.porrapp.service.sync;

import app.porrapp.service.admin.AdminAlertSender;
import app.porrapp.service.notification.PushMessage;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SyncOutageAlarmTest {
    /** Las 17:15 en Madrid. */
    private static final Instant START = Instant.parse("2026-12-19T16:15:00Z");

    private final AdminAlertSender alerts = mock(AdminAlertSender.class);
    private final SyncOutageAlarm alarm = new SyncOutageAlarm(alerts);
    private int pass;

    private void pass(String... unreachable) {
        alarm.passFinished(List.of(unreachable), START.plus(Duration.ofMinutes(15L * pass++)));
    }

    @Test
    void oneAlarmPerOutageAndAnotherWhenEverythingIsBack() {
        pass("LaLiga");
        pass("LaLiga");
        verifyNoInteractions(alerts);

        pass("LaLiga");
        pass("LaLiga", "NBA");
        pass("LaLiga", "NBA");
        pass("NBA");
        ArgumentCaptor<PushMessage> message = ArgumentCaptor.forClass(PushMessage.class);
        verify(alerts).alert(message.capture(), any());
        assertThat(message.getValue().title()).isEqualTo("No llegan resultados");
        assertThat(message.getValue().body())
                .isEqualTo("Desde las 17:15 no hay datos de LaLiga. Sus marcadores y puntos están parados.");

        pass();
        pass();
        verify(alerts, times(2)).alert(message.capture(), any());
        assertThat(message.getValue().title()).isEqualTo("Vuelven a llegar los resultados");
    }

    @Test
    void looseFailuresThatFixThemselvesAreNotAnOutage() {
        for (int i = 0; i < 5; i++) {
            pass("LaLiga");
            pass("LaLiga");
            pass("NBA");
        }
        pass();
        verifyNoInteractions(alerts);
    }

    @Test
    void aSecondOutageIsReportedAgain() {
        for (int i = 0; i < 2; i++) {
            pass("LaLiga");
            pass("LaLiga");
            pass("LaLiga");
            pass();
        }
        verify(alerts, times(4)).alert(any(), any());
    }

    @Test
    void failingToAlertDoesNotBreakTheSync() {
        when(alerts.alert(any(), any())).thenThrow(new IllegalStateException("sin red"));
        assertThatCode(() -> {
            pass("LaLiga");
            pass("LaLiga");
            pass("LaLiga");
        }).doesNotThrowAnyException();
    }
}
