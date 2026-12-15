package app.porrapp.service.notification;

import app.porrapp.TrackingTransactionManager;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class NativePushProbeServiceTest {

    private static final String TOKEN = "dXk3:APA91bFakeTokenForTests_0123456789-abcdef";
    private static final String ENDPOINT = FcmSender.endpointFor(TOKEN);

    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final FcmSender fcm = mock(FcmSender.class);
    private final MutableClock clock = new MutableClock();
    private final TrackingTransactionManager transactions = new TrackingTransactionManager();
    private final NativePushProbeService service =
            new NativePushProbeService(subscriptions, users, fcm, clock, transactions);

    private final UserAccount ana = UserAccount.builder().id(1L).googleEmail("ana@test.com").build();
    private final UserAccount bea = UserAccount.builder().id(2L).googleEmail("bea@test.com").build();

    @BeforeEach
    void setUp() {
        when(fcm.isEnabled()).thenReturn(true);
        when(users.findByGoogleEmail("ana@test.com")).thenReturn(Optional.of(ana));
        when(users.findByGoogleEmail("bea@test.com")).thenReturn(Optional.of(bea));
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(PushSubscription.builder()
                .id(9L).user(ana).endpoint(ENDPOINT).p256dh("fcm").auth("fcm").build()));
        when(fcm.sendData(eq(ENDPOINT), any(), anyInt())).thenReturn(WebPushSender.Result.SENT);
    }

    @Test
    void asksThePhoneSilentlyAndReturnsItsAnswerOnlyToItsOwner() {
        UUID probe = service.start("ana@test.com", TOKEN);
        verify(fcm).sendData(ENDPOINT, Map.of("estado", probe.toString()), 60);
        assertThat(service.result("ana@test.com", probe)).isNull();

        service.answer(probe, false);

        assertThat(service.result("ana@test.com", probe)).isFalse();
        assertThat(service.result("bea@test.com", probe)).isNull();
    }

    @Test
    void anotherAccountCannotProbeThePhone() {
        assertThatThrownBy(() -> service.start("bea@test.com", TOKEN)).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.start("ana@test.com", "https://evil.example/x"))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void unknownOrExpiredProbesAreIgnored() {
        service.answer(UUID.randomUUID(), true);
        UUID probe = service.start("ana@test.com", TOKEN);
        clock.advance(Duration.ofMinutes(3));
        service.answer(probe, true);
        assertThat(service.result("ana@test.com", probe)).isNull();
    }

    @Test
    void forgetsAPhoneThatNoLongerExists() {
        when(fcm.sendData(eq(ENDPOINT), any(), anyInt())).thenReturn(WebPushSender.Result.GONE);
        service.start("ana@test.com", TOKEN);
        verify(subscriptions).deleteByEndpointAndUserId(ENDPOINT, ana.getId());
    }

    private static String transactionNow() {
        return TransactionSynchronizationManager.isActualTransactionActive() ? "dentro" : "fuera";
    }

    @Test
    void theFcmSendHappensOutsideAnyTransaction() {
        List<String> steps = new ArrayList<>();
        when(subscriptions.findByEndpoint(ENDPOINT)).thenAnswer(call -> {
            steps.add("lee:" + transactionNow());
            return Optional.of(PushSubscription.builder().id(9L).user(ana).endpoint(ENDPOINT).p256dh("fcm").auth("fcm").build());
        });
        when(fcm.sendData(eq(ENDPOINT), any(), anyInt())).thenAnswer(call -> {
            steps.add("envía:" + transactionNow());
            return WebPushSender.Result.SENT;
        });

        service.start("ana@test.com", TOKEN);

        assertThat(steps).containsExactly("lee:dentro", "envía:fuera");
        assertThat(transactions.committed).isEqualTo(1);
    }

    @Test
    void aPhoneThatNoLongerExistsIsForgottenInAShortWriteTransactionAfterTheSend() {
        List<String> steps = new ArrayList<>();
        when(fcm.sendData(eq(ENDPOINT), any(), anyInt())).thenAnswer(call -> {
            steps.add("envía:" + transactionNow());
            return WebPushSender.Result.GONE;
        });
        when(subscriptions.deleteByEndpointAndUserId(ENDPOINT, ana.getId())).thenAnswer(call -> {
            steps.add("borra:" + transactionNow());
            return 1;
        });

        UUID probe = service.start("ana@test.com", TOKEN);

        assertThat(probe).isNotNull();
        assertThat(steps).containsExactly("envía:fuera", "borra:dentro");
        assertThat(transactions.committed).isEqualTo(2);
    }

    private static final class MutableClock extends Clock {
        private Instant now = Instant.parse("2026-11-30T20:00:00Z");

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }
}
