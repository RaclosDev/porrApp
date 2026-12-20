package app.porrapp.service.admin;

import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushDeviceStateRepository;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class PushCoverageWatchdogTest {
    private static final Instant NOW = Instant.parse("2026-12-20T09:00:00Z");

    private final PushDeviceStateRepository deviceStates = mock(PushDeviceStateRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final AdminAlertSender alerts = mock(AdminAlertSender.class);
    private final PushCoverageWatchdog watchdog = new PushCoverageWatchdog(deviceStates, users, alerts);

    @Test
    void looksAtDevicesSeenInTheLastDaysThatHaveHadTimeToRegister() {
        when(deviceStates.findUserIdsAllowedWithoutDevice(any(), any())).thenReturn(List.of());

        assertThat(watchdog.check(NOW)).isEmpty();

        verify(deviceStates).findUserIdsAllowedWithoutDevice(NOW.minus(PushCoverageWatchdog.WINDOW),
                NOW.minus(PushCoverageWatchdog.SETTLE));
        verifyNoInteractions(alerts);
    }

    @Test
    void tellsTheAdministratorWhoCannotReceiveAnything() {
        when(deviceStates.findUserIdsAllowedWithoutDevice(any(), any())).thenReturn(List.of(10L));
        when(users.findAllById(List.of(10L)))
                .thenReturn(List.of(UserAccount.builder().id(10L).participantName("Ana").build()));

        assertThat(watchdog.check(NOW)).containsExactly(10L);

        verify(alerts).alert(PushCoverageWatchdog.message(List.of("Ana")), NOW);
    }

    @Test
    void writesOneMessageForOnePersonAndAShortListForMany() {
        assertThat(PushCoverageWatchdog.message(List.of("Ana")).body())
                .isEqualTo("Ana tiene los avisos permitidos pero ningún dispositivo registrado: no le llega nada.");
        assertThat(PushCoverageWatchdog.message(List.of("A", "B", "C", "D", "E", "F", "G")).body())
                .startsWith("A, B, C, D, E y 2 más tienen los avisos permitidos");
    }
}
