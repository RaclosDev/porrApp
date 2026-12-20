package app.porrapp.service.admin;

import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.service.notification.EmailSender;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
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
import static org.mockito.Mockito.when;

class AdminAlertSenderTest {
    private static final Instant NOW = Instant.parse("2026-12-20T09:00:00Z");
    private static final PushMessage MESSAGE =
            new PushMessage("Algo no va", "Primera línea <b>\nSegunda línea", "/gestion-7k2q", "admin-test");

    private final AdminAccess access = mock(AdminAccess.class);
    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final WebPushSender sender = mock(WebPushSender.class);
    private final EmailSender emailSender = mock(EmailSender.class);
    private final PushNotificationLogService notificationLog = mock(PushNotificationLogService.class);
    private final AdminAlertSender alerts = new AdminAlertSender(access, subscriptions, sender, emailSender,
            JsonMapper.builder().build(), notificationLog, "https://porrapp.test/");

    private final UserAccount admin = UserAccount.builder().id(1L).build();
    private final PushSubscription adminPhone = PushSubscription.builder().id(5L).user(admin)
            .endpoint("https://web.push.apple.com/admin").p256dh("key").auth("auth").build();

    @BeforeEach
    void setUp() {
        when(sender.isEnabled()).thenReturn(true);
        when(emailSender.enabled()).thenReturn(true);
        when(access.adminUserIds()).thenReturn(List.of(1L));
        when(access.adminAddresses()).thenReturn(List.of("admin@test.invalid"));
        when(subscriptions.findByUserIdIn(List.of(1L))).thenReturn(List.of(adminPhone));
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.SENT);
    }

    @Test
    void sendsTheAlarmAsANotificationAndAsAnEmail() {
        assertThat(alerts.alert(MESSAGE, NOW)).isEqualTo(2);

        verify(sender).send(eq("https://web.push.apple.com/admin"), eq("key"), eq("auth"),
                eq(MESSAGE.toJson(JsonMapper.builder().build())), eq(AdminAlertSender.TTL_SECONDS), eq(1L));
        verify(notificationLog).record(1L, MESSAGE, NOW);
        ArgumentCaptor<EmailSender.Email> email = ArgumentCaptor.forClass(EmailSender.Email.class);
        verify(emailSender).send(email.capture());
        assertThat(email.getValue().to()).isEqualTo("admin@test.invalid");
        assertThat(email.getValue().subject()).isEqualTo("PorrApp: Algo no va");
        assertThat(email.getValue().text())
                .isEqualTo("Primera línea <b>\nSegunda línea\n\nhttps://porrapp.test/gestion-7k2q\n\nPorrApp\n");
        assertThat(email.getValue().html())
                .contains("Primera línea &lt;b&gt;<br>Segunda línea")
                .contains("href=\"https://porrapp.test/gestion-7k2q\"");
    }

    @Test
    void theEmailStillGoesOutWhenNotificationsAreBroken() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenThrow(new IllegalStateException("sin servicio push"));

        assertThat(alerts.alert(MESSAGE, NOW)).isEqualTo(1);

        verify(emailSender).send(any());
    }

    @Test
    void theEmailStillGoesOutWhenTheAdministratorHasNoDevice() {
        when(subscriptions.findByUserIdIn(List.of(1L))).thenReturn(List.of());

        assertThat(alerts.alert(MESSAGE, NOW)).isEqualTo(1);

        verify(emailSender).send(any());
        verify(notificationLog, never()).record(anyLong(), any(), any());
    }

    @Test
    void theNotificationStillGoesOutWithoutAnEmailProvider() {
        when(emailSender.enabled()).thenReturn(false);

        assertThat(alerts.alert(MESSAGE, NOW)).isEqualTo(1);

        verify(emailSender, never()).send(any());
        verify(sender).send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong());
    }

    @Test
    void dropsAnAdministratorDeviceThatHasExpired() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.GONE);

        assertThat(alerts.alert(MESSAGE, NOW)).isEqualTo(1);

        verify(subscriptions).deleteByEndpoint("https://web.push.apple.com/admin");
        verify(notificationLog, never()).record(anyLong(), any(), any());
    }

    @Test
    void saysSoWhenNothingCouldBeSent() {
        when(sender.isEnabled()).thenReturn(false);
        when(emailSender.enabled()).thenReturn(false);

        assertThat(alerts.alert(MESSAGE, NOW)).isZero();
    }
}
