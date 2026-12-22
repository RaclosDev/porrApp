package app.porrapp.service.account;

import app.porrapp.service.notification.EmailSender;
import app.porrapp.service.notification.EmailSender.Email;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Topes de correos de registro y contraseña: por IP, entre todos y por email. */
class AccountEmailThrottleTest {
    private static final Email EMAIL = new Email("ana@test.invalid", "Asunto", "Texto", "<p>Texto</p>");

    private Instant now = Instant.parse("2026-12-22T10:00:00Z");
    private final Clock clock = new Clock() {
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    };
    private final EmailSender sender = mock(EmailSender.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final AccountEmailThrottle throttle = new AccountEmailThrottle(sender, events, 3, 5, clock);

    @BeforeEach
    void emailIsConfigured() {
        when(sender.enabled()).thenReturn(true);
    }

    private void assertRefused(String ip) {
        assertThatThrownBy(() -> throttle.requireRoom(ip)).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void oneAddressRunsOutWithoutAffectingTheOthers() {
        for (int i = 0; i < 3; i++) throttle.requireRoom("203.0.113.7");
        assertRefused("203.0.113.7");
        assertThatCode(() -> throttle.requireRoom("203.0.113.8")).doesNotThrowAnyException();
        verifyNoInteractions(events);

        now = now.plus(Duration.ofHours(1));
        assertThatCode(() -> throttle.requireRoom("203.0.113.7")).doesNotThrowAnyException();
    }

    @Test
    void theHourlyTotalStopsEveryoneAndTellsTheAdministratorOnce() {
        for (int i = 0; i < 5; i++) {
            throttle.requireRoom("203.0.113." + i);
            throttle.send(EMAIL);
        }
        assertRefused("198.51.100.1");
        assertRefused("198.51.100.2");

        verify(sender, times(5)).send(EMAIL);
        verify(events).publishEvent(new AccountEmailLimitReached(5));

        now = now.plus(Duration.ofHours(1));
        assertThatCode(() -> throttle.requireRoom("198.51.100.1")).doesNotThrowAnyException();
    }

    @Test
    void askingWithoutSendingDoesNotUseUpTheTotal() {
        for (int i = 0; i < 50; i++) throttle.requireRoom("203.0.113." + i);
        verify(events, times(0)).publishEvent(any());
    }

    @Test
    void withoutAnEmailProviderThereIsNothingToProtect() {
        when(sender.enabled()).thenReturn(false);
        assertThatCode(() -> {
            for (int i = 0; i < 50; i++) throttle.requireRoom("203.0.113.7");
        }).doesNotThrowAnyException();
    }

    @Test
    void oneEmailPerAddressAndMinute() {
        assertThat(throttle.tryAcquire("ana@test.invalid")).isTrue();
        assertThat(throttle.tryAcquire("ana@test.invalid")).isFalse();
        now = now.plus(AccountEmailThrottle.INTERVAL);
        assertThat(throttle.tryAcquire("ana@test.invalid")).isTrue();
    }
}
