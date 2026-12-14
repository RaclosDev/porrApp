package app.porrapp.service.league;

import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import tools.jackson.databind.json.JsonMapper;

import java.util.Collection;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PokerAlertsNotifierTest {

    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final WebPushSender sender = mock(WebPushSender.class);
    private final PushNotificationLogService notificationLog = mock(PushNotificationLogService.class);
    private final PokerAlertsNotifier notifier = new PokerAlertsNotifier(users,
            new LeaguePushDelivery(subscriptions, sender, JsonMapper.builder().build(), notificationLog));

    private final UserAccount ana = UserAccount.builder().id(1L).build();
    private final UserAccount luis = UserAccount.builder().id(2L).build();
    private final PushMessage message = new PushMessage("Ha empezado el torneo", "Sábados. Ciegas 25 / 50.",
            "/poker/mesa?group=5", "poker-clock-3");

    @BeforeEach
    void setUp() {
        when(sender.isEnabled()).thenReturn(true);
        when(users.findAllById(any())).thenReturn(List.of(ana, luis));
        when(subscriptions.findByUserIdIn(any())).thenAnswer(inv -> {
            Collection<Long> ids = inv.getArgument(0);
            return List.of(device(ana, "a"), device(luis, "l")).stream()
                    .filter(d -> ids.contains(d.getUser().getId()))
                    .toList();
        });
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.SENT);
    }

    @Test
    void sendsThePokerAlertUnchangedToItsRecipients() {
        assertThat(notifier.notifyPoker(event(60_000))).isEqualTo(2);

        ArgumentCaptor<String> payload = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<Integer> ttl = ArgumentCaptor.forClass(Integer.class);
        verify(sender).send(eq("https://push.test/a"), anyString(), anyString(), payload.capture(), ttl.capture(), eq(1L));
        assertThat(payload.getValue()).contains("Ha empezado el torneo", "Sábados. Ciegas 25 / 50.",
                "/poker/mesa?group=5", "poker-clock-3");
        // El aviso caduca con el nivel: no se entrega a un móvil que vuelve a tener cobertura más tarde.
        assertThat(ttl.getValue()).isBetween(1, 60);
        verify(notificationLog).record(eq(2L), eq(message), any());
    }

    @Test
    void whoTurnedOffPokerAlertsIsNotNotified() {
        ana.setPokerAlertsEnabled(false);

        assertThat(notifier.notifyPoker(event(60_000))).isEqualTo(1);
        verify(sender, never()).send(eq("https://push.test/a"), anyString(), anyString(), anyString(), anyInt(), anyLong());
        verify(notificationLog).record(eq(2L), any(), any());
    }

    @Test
    void theOtherPreferencesDoNotSilencePokerAlerts() {
        ana.setMatchRemindersEnabled(false);
        ana.setMemberJoinedAlertsEnabled(false);
        ana.setMatchdayFinishedAlertsEnabled(false);
        ana.setBoardGameAlertsEnabled(false);

        assertThat(notifier.notifyPoker(event(60_000))).isEqualTo(2);
        verify(notificationLog).record(eq(1L), any(), any());
    }

    @Test
    void anExpiredAlertIsNotSent() {
        assertThat(notifier.notifyPoker(event(-1))).isZero();
        verify(sender, never()).send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong());
    }

    @Test
    void sendsNothingWhenPushIsNotConfigured() {
        when(sender.isEnabled()).thenReturn(false);

        assertThat(notifier.notifyPoker(event(60_000))).isZero();
        verify(sender, never()).send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong());
    }

    @Test
    void aPushFailureIsSwallowed() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenThrow(new IllegalStateException("push caído"));

        assertThatCode(() -> notifier.onPokerNotification(event(60_000))).doesNotThrowAnyException();
    }

    private PokerNotificationEvent event(long millisLeft) {
        return new PokerNotificationEvent(Set.of(1L, 2L), message, System.currentTimeMillis() + millisLeft);
    }

    private static PushSubscription device(UserAccount user, String key) {
        return PushSubscription.builder().user(user).endpoint("https://push.test/" + key).p256dh("p").auth("x").build();
    }
}
