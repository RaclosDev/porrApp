package app.porrapp.service.notification;

import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushSubscriptionRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Entrega de un aviso: a los dispositivos y, si ninguno lo recibe, por correo. */
class ReminderDeliveryTest {
    private static final Instant NOW = Instant.parse("2027-03-01T10:00:00Z");

    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final WebPushSender sender = mock(WebPushSender.class);
    private final PushNotificationLogService history = mock(PushNotificationLogService.class);
    private final ReminderEmailChannel emails = mock(ReminderEmailChannel.class);
    private final ReminderDelivery delivery =
            new ReminderDelivery(subscriptions, sender, new ObjectMapper(), history, emails);
    private final PushMessage message = new PushMessage("Título", "Texto", "/prediction?group=7", "tag");
    private final UserAccount user = UserAccount.builder().id(1L).build();

    private PushSubscription device(String endpoint) {
        return PushSubscription.builder().user(user).endpoint(endpoint).p256dh("key").auth("auth").build();
    }

    @Test
    @DisplayName("Un dispositivo que lo recibe basta, aunque otro lo tenga en cola")
    void oneDeviceIsEnough() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), eq(600), eq(1L)))
                .thenReturn(WebPushSender.Result.QUEUED, WebPushSender.Result.SENT);

        assertEquals(ReminderDelivery.Outcome.SENT,
                delivery.deliver(1L, List.of(device("apple"), device("android")), message, 600, NOW));
        verify(history).record(1L, message, NOW);
        verifyNoInteractions(emails);
    }

    @Test
    @DisplayName("En cola no va por correo ni queda en el historial: se reintenta")
    void queuedIsRetriedNotEmailed() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.QUEUED);

        assertEquals(ReminderDelivery.Outcome.QUEUED, delivery.deliver(1L, List.of(device("apple")), message, 600, NOW));
        verifyNoInteractions(emails, history);
    }

    @Test
    @DisplayName("Un aviso solo para dispositivos no va nunca por correo")
    void deviceOnlyNoticesAreNeverEmailed() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.GONE);

        assertEquals(ReminderDelivery.Outcome.NONE,
                delivery.deliverToDevices(1L, List.of(device("old")), message, 600, NOW));
        verifyNoInteractions(emails);
    }

    @Test
    @DisplayName("Sin dispositivos, o con todos caducados, va por correo")
    void withoutWorkingDevicesItGoesByEmail() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.GONE);
        when(emails.remind(1L, message, NOW)).thenReturn(true, false);

        assertEquals(ReminderDelivery.Outcome.EMAILED, delivery.deliver(1L, List.of(device("old")), message, 600, NOW));
        verify(subscriptions).deleteByEndpoint("old");
        verify(history).record(1L, message, NOW);
        assertEquals(ReminderDelivery.Outcome.NONE, delivery.deliver(1L, List.of(), message, 600, NOW),
                "si el correo no sale (tope diario) se reintenta");
    }
}
