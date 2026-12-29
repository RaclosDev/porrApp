package app.porrapp.service.notification;

import app.porrapp.model.PushSubscription;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AndroidDailyNudgeTest {
    /** Las 14:30 en Madrid; el día empezó a las 5:00, no a medianoche. */
    private static final Instant NOW = Instant.parse("2026-12-29T13:30:00Z");
    private static final Instant TODAY = Instant.parse("2026-12-29T04:00:00Z");

    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final ReminderDelivery delivery = mock(ReminderDelivery.class);
    private final AndroidDailyNudge nudge = new AndroidDailyNudge(users, delivery, true);

    private final PushSubscription phone = device(FcmSender.ENDPOINT_PREFIX + "token");
    private final PushSubscription browser = device("https://fcm.googleapis.com/fcm/send/abc");

    @Test
    void goesOnlyToThePhoneOfWhoHasNotOpenedTheAppToday() {
        when(users.findIdsWithAndroidAppUnopenedSince(TODAY)).thenReturn(List.of(1L, 2L));
        when(delivery.devicesOf(List.of(1L, 2L))).thenReturn(Map.of(1L, List.of(browser, phone), 2L, List.of(browser)));
        when(delivery.deliverToDevices(any(), any(), any(), anyInt(), any())).thenReturn(ReminderDelivery.Outcome.SENT);

        assertThat(nudge.send(AndroidDailyNudge.LUNCH, AndroidDailyNudge.LUNCH_TTL, NOW)).isEqualTo(1);

        verify(delivery).deliverToDevices(1L, List.of(phone), AndroidDailyNudge.LUNCH, 5 * 3600, NOW);
        verify(delivery, never()).deliverToDevices(eq(2L), any(), any(), anyInt(), any());
    }

    @Test
    void oneFailureDoesNotLeaveTheRestWithoutIt() {
        when(users.findIdsWithAndroidAppUnopenedSince(TODAY)).thenReturn(List.of(1L, 2L));
        when(delivery.devicesOf(any())).thenReturn(Map.of(1L, List.of(phone), 2L, List.of(phone)));
        when(delivery.deliverToDevices(eq(1L), any(), any(), anyInt(), any())).thenThrow(new IllegalStateException("x"));
        when(delivery.deliverToDevices(eq(2L), any(), any(), anyInt(), any())).thenReturn(ReminderDelivery.Outcome.SENT);

        assertThat(nudge.send(AndroidDailyNudge.EVENING, AndroidDailyNudge.EVENING_TTL, NOW)).isEqualTo(1);
    }

    @Test
    void canBeSwitchedOff() {
        when(delivery.enabled()).thenReturn(true);
        new AndroidDailyNudge(users, delivery, false).atLunch();
        verifyNoInteractions(users);
    }

    private static PushSubscription device(String endpoint) {
        return PushSubscription.builder().endpoint(endpoint).build();
    }
}
