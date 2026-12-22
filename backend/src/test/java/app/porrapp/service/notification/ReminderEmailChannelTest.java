package app.porrapp.service.notification;

import app.porrapp.config.JwtUtil;
import app.porrapp.model.MatchReminderSent;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MatchReminderSentRepository;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.env.MockEnvironment;

import java.time.Instant;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ReminderEmailChannelTest {
    private static final Instant NOW = Instant.parse("2026-12-20T19:00:00Z");
    private static final PushMessage MESSAGE = new PushMessage("Te falta predecir Betis – Sevilla",
            "Los del barrio · cierra a las 21:00", "/jornadas?group=5", "prediction-reminder");

    private final EmailSender emailSender = mock(EmailSender.class);
    private final MatchReminderSentRepository reminders = mock(MatchReminderSentRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final ReminderUnsubscribe unsubscribe = new ReminderUnsubscribe(
            new JwtUtil("clave-de-pruebas-de-mas-de-32-caracteres", new MockEnvironment()), users,
            "https://porrapp.test/");
    private final ReminderEmailChannel channel =
            new ReminderEmailChannel(emailSender, reminders, users, unsubscribe, "https://porrapp.test/");

    @BeforeEach
    void setUp() {
        when(emailSender.enabled()).thenReturn(true);
        when(emailSender.sendAndWait(any())).thenReturn(true);
        when(users.findById(1L)).thenReturn(Optional.of(UserAccount.builder().id(1L)
                .googleEmail("ana@test.invalid").participantName("Ana").build()));
    }

    @Test
    void sendsTheSameReminderByEmailWithALinkToPredict() {
        assertThat(channel.remind(1L, MESSAGE, NOW)).isTrue();

        verify(reminders).existsForUserByChannelSince(1L, MatchReminderSent.EMAIL,
                NOW.minus(ReminderEmailChannel.PAUSE));
        ArgumentCaptor<EmailSender.Email> email = ArgumentCaptor.forClass(EmailSender.Email.class);
        verify(emailSender).sendAndWait(email.capture());
        assertThat(email.getValue().unsubscribeLink()).isEqualTo(unsubscribe.link(1L));
        assertThat(email.getValue().to()).isEqualTo("ana@test.invalid");
        assertThat(email.getValue().subject()).isEqualTo("Te falta predecir Betis – Sevilla");
        assertThat(email.getValue().text())
                .startsWith("Hola, Ana:")
                .contains("Los del barrio · cierra a las 21:00.")
                .contains("https://porrapp.test/jornadas?group=5")
                .contains("como mucho uno al día")
                .contains("dentro de «Avisos»");
        assertThat(email.getValue().html())
                .contains("href=\"https://porrapp.test/jornadas?group=5\"")
                .contains("Hacer mi predicción");
    }

    @Test
    void aRejectedEmailDoesNotCountAsSentAndIsTriedAgainLater() {
        when(emailSender.sendAndWait(any())).thenReturn(false, true);

        assertThat(channel.remind(1L, MESSAGE, NOW)).isFalse();
        assertThat(channel.remind(1L, MESSAGE, NOW.plusSeconds(300))).isFalse();
        verify(emailSender).sendAndWait(any());

        assertThat(channel.remind(1L, MESSAGE, NOW.plus(ReminderEmailChannel.RETRY_PAUSE))).isTrue();
    }

    @Test
    void sendsAtMostOneEmailADayToEachPerson() {
        when(reminders.existsForUserByChannelSince(any(), any(), any())).thenReturn(true);

        assertThat(channel.remind(1L, MESSAGE, NOW)).isFalse();

        verify(emailSender, never()).sendAndWait(any());
    }

    @Test
    void doesNothingWithoutAnEmailProvider() {
        when(emailSender.enabled()).thenReturn(false);

        assertThat(channel.remind(1L, MESSAGE, NOW)).isFalse();

        verify(emailSender, never()).sendAndWait(any());
    }

    @Test
    void doesNothingForAnAccountWithoutAddress() {
        when(users.findById(2L)).thenReturn(Optional.empty());
        when(users.findById(3L)).thenReturn(Optional.of(UserAccount.builder().id(3L).googleEmail(" ").build()));

        assertThat(channel.remind(2L, MESSAGE, NOW)).isFalse();
        assertThat(channel.remind(3L, MESSAGE, NOW)).isFalse();

        verify(emailSender, never()).sendAndWait(any());
    }
}
