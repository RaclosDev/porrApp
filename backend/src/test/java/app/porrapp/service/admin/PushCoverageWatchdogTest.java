package app.porrapp.service.admin;

import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushDeviceStateRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class PushCoverageWatchdogTest {
    private static final Instant NOW = Instant.parse("2026-12-20T09:00:00Z");

    private final AdminAccess access = mock(AdminAccess.class);
    private final PushDeviceStateRepository deviceStates = mock(PushDeviceStateRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final WebPushSender sender = mock(WebPushSender.class);
    private final PushNotificationLogService notificationLog = mock(PushNotificationLogService.class);
    private final PushCoverageWatchdog watchdog = new PushCoverageWatchdog(access, deviceStates, users,
            subscriptions, sender, JsonMapper.builder().build(), notificationLog);

    private final UserAccount admin = UserAccount.builder().id(1L).build();
    private final PushSubscription adminPhone = PushSubscription.builder().id(5L).user(admin)
            .endpoint("https://web.push.apple.com/admin").p256dh("key").auth("auth").build();

    @BeforeEach
    void setUp() {
        when(sender.isEnabled()).thenReturn(true);
        when(access.adminUserIds()).thenReturn(List.of(1L));
        when(subscriptions.findByUserIdIn(List.of(1L))).thenReturn(List.of(adminPhone));
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.SENT);
    }

    @Test
    void looksAtDevicesSeenInTheLastDaysThatHaveHadTimeToRegister() {
        when(deviceStates.findUserIdsAllowedWithoutDevice(any(), any())).thenReturn(List.of());

        assertThat(watchdog.check(NOW)).isEmpty();

        verify(deviceStates).findUserIdsAllowedWithoutDevice(NOW.minus(PushCoverageWatchdog.WINDOW),
                NOW.minus(PushCoverageWatchdog.SETTLE));
        verifyNoInteractions(sender, notificationLog);
    }

    @Test
    void tellsTheAdministratorWhoCannotReceiveAnything() {
        when(deviceStates.findUserIdsAllowedWithoutDevice(any(), any())).thenReturn(List.of(10L));
        when(users.findAllById(List.of(10L)))
                .thenReturn(List.of(UserAccount.builder().id(10L).participantName("Neglaso").build()));

        assertThat(watchdog.check(NOW)).containsExactly(10L);

        PushMessage expected = PushCoverageWatchdog.message(List.of("Neglaso"));
        verify(sender).send(eq("https://web.push.apple.com/admin"), eq("key"), eq("auth"),
                eq(expected.toJson(JsonMapper.builder().build())), eq(PushCoverageWatchdog.TTL_SECONDS), eq(1L));
        verify(notificationLog).record(1L, expected, NOW);
    }

    @Test
    void dropsAnAdministratorDeviceThatHasExpired() {
        when(deviceStates.findUserIdsAllowedWithoutDevice(any(), any())).thenReturn(List.of(10L));
        when(users.findAllById(List.of(10L)))
                .thenReturn(List.of(UserAccount.builder().id(10L).participantName("Neglaso").build()));
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.GONE);

        watchdog.check(NOW);

        verify(subscriptions).deleteByEndpoint("https://web.push.apple.com/admin");
        verify(notificationLog, never()).record(anyLong(), any(), any());
    }

    @Test
    void writesOneMessageForOnePersonAndAShortListForMany() {
        assertThat(PushCoverageWatchdog.message(List.of("Neglaso")).body())
                .isEqualTo("Neglaso tiene los avisos permitidos pero ningún dispositivo registrado: no le llega nada.");
        assertThat(PushCoverageWatchdog.message(List.of("A", "B", "C", "D", "E", "F", "G")).body())
                .startsWith("A, B, C, D, E y 2 más tienen los avisos permitidos");
    }
}
