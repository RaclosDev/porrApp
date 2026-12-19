package app.porrapp.service.notification;

import app.porrapp.TrackingTransactionManager;
import app.porrapp.dto.PushSubscriptionRequest;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PushSubscriptionServiceTest {

    private static final String ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";
    private static final String P256DH = "BOrK7iT5c2gQ0lC0e3n8uQ";
    private static final String AUTH = "c2VjcmV0LWF1dGg";

    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final WebPushSender sender = mock(WebPushSender.class);
    private final TrackingTransactionManager transactions = new TrackingTransactionManager();
    private final PushSubscriptionService service =
            new PushSubscriptionService(subscriptions, users, sender, transactions);

    private UserAccount ana;
    private UserAccount bea;

    @BeforeEach
    void setUp() {
        ana = UserAccount.builder().id(1L).googleEmail("ana@test.com").build();
        bea = UserAccount.builder().id(2L).googleEmail("bea@test.com").build();
        when(users.findByGoogleEmail("ana@test.com")).thenReturn(Optional.of(ana));
        when(users.findByGoogleEmail("bea@test.com")).thenReturn(Optional.of(bea));
    }

    private static PushSubscription stored(UserAccount owner, String p256dh, String auth) {
        return PushSubscription.builder().id(9L).user(owner).endpoint(ENDPOINT).p256dh(p256dh).auth(auth).build();
    }

    @Test
    void newAccountsGetPokerAndBoardGameAlertsLikeTheOthers() {
        var config = service.config("ana@test.com");

        assertThat(config.pokerEnabled()).isTrue();
        assertThat(config.boardGamesEnabled()).isTrue();
    }

    @Test
    void eachPreferenceIsSavedOnItsOwnAndTheOnesNotSentDoNotChange() {
        service.setPreferences("ana@test.com",
                new app.porrapp.dto.PushPreferencesRequest(null, null, null, false, null));

        assertThat(ana.isPokerAlertsEnabled()).isFalse();
        assertThat(ana.isBoardGameAlertsEnabled()).isTrue();
        assertThat(ana.isMemberJoinedAlertsEnabled()).isTrue();

        service.setPreferences("ana@test.com",
                new app.porrapp.dto.PushPreferencesRequest(null, null, null, null, false));

        assertThat(ana.isPokerAlertsEnabled()).isFalse();
        assertThat(ana.isBoardGameAlertsEnabled()).isFalse();
        assertThat(service.config("ana@test.com").pokerEnabled()).isFalse();
        assertThat(service.config("ana@test.com").boardGamesEnabled()).isFalse();
        assertThat(ana.isMatchRemindersEnabled()).isTrue();
        verify(users, org.mockito.Mockito.times(2)).save(ana);
    }

    @Test
    void testNotificationCannotTargetAnotherAccountsDevice() {
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(stored(bea, P256DH, AUTH)));
        assertThatThrownBy(() -> service.testNotification("ana@test.com", ENDPOINT)).isInstanceOf(BusinessException.class);
        org.mockito.Mockito.verifyNoInteractions(sender);
    }

    @Test
    void testNotificationReportsProviderAcceptanceWithoutChangingPreferences() {
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(stored(ana, P256DH, AUTH)));
        when(sender.send(org.mockito.ArgumentMatchers.eq(ENDPOINT), org.mockito.ArgumentMatchers.eq(P256DH),
                org.mockito.ArgumentMatchers.eq(AUTH), org.mockito.ArgumentMatchers.contains("Prueba de notificaciones"),
                org.mockito.ArgumentMatchers.eq(60), org.mockito.ArgumentMatchers.eq(ana.getId()))).thenReturn(WebPushSender.Result.SENT);
        service.testNotification("ana@test.com", ENDPOINT);
        verify(users, never()).save(any());
        verify(subscriptions, never()).deleteByEndpointAndUserId(any(), any());
    }

    @Test
    void testNotificationRemovesOnlyAnExpiredDeviceAndReportsFailure() {
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(stored(ana, P256DH, AUTH)));
        when(sender.send(any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyInt(), any())).thenReturn(WebPushSender.Result.GONE);
        assertThatThrownBy(() -> service.testNotification("ana@test.com", ENDPOINT))
                .isInstanceOf(BusinessException.class).hasMessageContaining("caducado");
        verify(subscriptions).deleteByEndpointAndUserId(ENDPOINT, ana.getId());
    }

    private static String transactionNow() {
        return TransactionSynchronizationManager.isActualTransactionActive() ? "dentro" : "fuera";
    }

    @Test
    void testNotificationDoesTheNetworkSendOutsideAnyTransaction() {
        List<String> steps = new ArrayList<>();
        when(subscriptions.findByEndpoint(ENDPOINT)).thenAnswer(call -> {
            steps.add("lee:" + transactionNow());
            return Optional.of(stored(ana, P256DH, AUTH));
        });
        when(sender.send(any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyInt(), any())).thenAnswer(call -> {
            steps.add("envía:" + transactionNow());
            return WebPushSender.Result.SENT;
        });

        service.testNotification("ana@test.com", ENDPOINT);

        assertThat(steps).containsExactly("lee:dentro", "envía:fuera");
        assertThat(transactions.committed).isEqualTo(1);
    }

    @Test
    void anExpiredDeviceIsRemovedInItsOwnShortTransactionAfterTheSend() {
        List<String> steps = new ArrayList<>();
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(stored(ana, P256DH, AUTH)));
        when(sender.send(any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyInt(), any())).thenAnswer(call -> {
            steps.add("envía:" + transactionNow());
            return WebPushSender.Result.GONE;
        });
        when(subscriptions.deleteByEndpointAndUserId(ENDPOINT, ana.getId())).thenAnswer(call -> {
            steps.add("borra:" + transactionNow());
            return 1;
        });

        assertThatThrownBy(() -> service.testNotification("ana@test.com", ENDPOINT))
                .isInstanceOfSatisfying(BusinessException.class,
                        e -> assertThat(e.getStatus()).isEqualTo(org.springframework.http.HttpStatus.GONE));

        assertThat(steps).containsExactly("envía:fuera", "borra:dentro");
        assertThat(transactions.begun).isEqualTo(2);
        assertThat(transactions.committed).isEqualTo(2);
    }

    @Test
    void failedTestNeverClaimsAcceptance() {
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(stored(ana, P256DH, AUTH)));
        when(sender.send(any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyInt(), any())).thenReturn(WebPushSender.Result.FAILED);
        assertThatThrownBy(() -> service.testNotification("ana@test.com", ENDPOINT))
                .isInstanceOf(BusinessException.class).hasMessageContaining("no ha aceptado");
        verify(subscriptions, never()).deleteByEndpointAndUserId(any(), any());
    }

    @Test
    void theSameBrowserMovesToTheAccountThatSignsIn() {
        PushSubscription subscription = stored(ana, P256DH, AUTH);
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(subscription));

        service.subscribe("bea@test.com", new PushSubscriptionRequest(ENDPOINT, P256DH, AUTH));

        assertThat(subscription.getUser()).isSameAs(bea);
        verify(subscriptions).save(subscription);
    }

    @Test
    void anotherAccountCannotTakeAnEndpointWithDifferentKeys() {
        PushSubscription subscription = stored(ana, P256DH, AUTH);
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(subscription));

        assertThatThrownBy(() -> service.subscribe("bea@test.com",
                new PushSubscriptionRequest(ENDPOINT, "QkVBLWtleQ", "QkVBLWF1dGg")))
                .isInstanceOf(BusinessException.class);

        assertThat(subscription.getUser()).isSameAs(ana);
        verify(subscriptions, never()).save(any());
    }

    @Test
    void theOwnerCanRenewItsKeys() {
        PushSubscription subscription = stored(ana, P256DH, AUTH);
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.of(subscription));

        service.subscribe("ana@test.com", new PushSubscriptionRequest(ENDPOINT, "TlVFVkEta2V5", AUTH));

        assertThat(subscription.getP256dh()).isEqualTo("TlVFVkEta2V5");
        verify(subscriptions).save(subscription);
    }

    @Test
    void aNewDeviceBeyondTheLimitDropsTheOldestOnes() {
        List<PushSubscription> current = new ArrayList<>(IntStream.range(0, PushSubscriptionService.MAX_SUBSCRIPTIONS_PER_USER)
                .mapToObj(i -> PushSubscription.builder().id((long) i).user(ana).build())
                .toList());
        when(subscriptions.findByEndpoint(ENDPOINT)).thenReturn(Optional.empty());
        when(subscriptions.findByUserIdOrderByCreatedAtAsc(1L)).thenReturn(current);

        service.subscribe("ana@test.com", new PushSubscriptionRequest(ENDPOINT, P256DH, AUTH));

        ArgumentCaptor<Iterable<PushSubscription>> dropped = ArgumentCaptor.captor();
        verify(subscriptions).deleteAll(dropped.capture());
        assertThat(dropped.getValue()).containsExactly(current.get(0));
        verify(subscriptions).save(any(PushSubscription.class));
    }

    private static final String FCM_TOKEN = "dXk3:APA91bFakeTokenForTests_0123456789-abcdef";

    @Test
    void subscribeNativeStoresTheAppDeviceWithItsFcmToken() {
        when(sender.isNativeEnabled()).thenReturn(true);
        when(subscriptions.findByEndpoint(FcmSender.endpointFor(FCM_TOKEN))).thenReturn(Optional.empty());
        when(subscriptions.findByUserIdOrderByCreatedAtAsc(ana.getId())).thenReturn(List.of());

        service.subscribeNative("ana@test.com", FCM_TOKEN);

        ArgumentCaptor<PushSubscription> saved = ArgumentCaptor.forClass(PushSubscription.class);
        verify(subscriptions).save(saved.capture());
        assertThat(saved.getValue().getEndpoint()).isEqualTo("fcm-token:" + FCM_TOKEN);
        assertThat(saved.getValue().getUser()).isEqualTo(ana);
    }

    @Test
    void subscribeNativeMovesTheDeviceToTheAccountNowSignedIn() {
        when(sender.isNativeEnabled()).thenReturn(true);
        PushSubscription device = PushSubscription.builder().id(9L).user(bea).receiptsEnabled(true)
                .endpoint(FcmSender.endpointFor(FCM_TOKEN)).p256dh("fcm").auth("fcm").build();
        when(subscriptions.findByEndpoint(FcmSender.endpointFor(FCM_TOKEN))).thenReturn(Optional.of(device));

        service.subscribeNative("ana@test.com", FCM_TOKEN);

        assertThat(device.getUser()).isEqualTo(ana);
        assertThat(device.isReceiptsEnabled()).isFalse();
        verify(subscriptions).save(device);
    }

    @Test
    void subscribeNativeRefusesATokenGoogleNoLongerAcceptsAndAsksOutsideAnyTransaction() {
        when(sender.isNativeEnabled()).thenReturn(true);
        when(subscriptions.findByEndpoint(FcmSender.endpointFor(FCM_TOKEN))).thenReturn(Optional.empty());
        List<String> steps = new ArrayList<>();
        when(sender.validateNative(FcmSender.endpointFor(FCM_TOKEN))).thenAnswer(call -> {
            steps.add("pregunta:" + transactionNow());
            return WebPushSender.Result.GONE;
        });

        assertThatThrownBy(() -> service.subscribeNative("ana@test.com", FCM_TOKEN))
                .isInstanceOfSatisfying(BusinessException.class,
                        e -> assertThat(e.getStatus()).isEqualTo(org.springframework.http.HttpStatus.GONE));

        assertThat(steps).containsExactly("pregunta:fuera");
        verify(subscriptions, never()).save(any());
    }

    @Test
    void subscribeNativeKeepsADeviceWhenGoogleCannotBeAsked() {
        when(sender.isNativeEnabled()).thenReturn(true);
        when(subscriptions.findByEndpoint(FcmSender.endpointFor(FCM_TOKEN))).thenReturn(Optional.empty());
        when(subscriptions.findByUserIdOrderByCreatedAtAsc(ana.getId())).thenReturn(List.of());
        when(sender.validateNative(any())).thenReturn(WebPushSender.Result.FAILED);

        service.subscribeNative("ana@test.com", FCM_TOKEN);

        verify(subscriptions).save(any(PushSubscription.class));
    }

    @Test
    void subscribeNativeDoesNotAskGoogleAboutADeviceItAlreadyHas() {
        when(sender.isNativeEnabled()).thenReturn(true);
        PushSubscription device = PushSubscription.builder().id(9L).user(ana)
                .endpoint(FcmSender.endpointFor(FCM_TOKEN)).p256dh("fcm").auth("fcm").build();
        when(subscriptions.findByEndpoint(FcmSender.endpointFor(FCM_TOKEN))).thenReturn(Optional.of(device));

        service.subscribeNative("ana@test.com", FCM_TOKEN);

        verify(sender, never()).validateNative(any());
    }

    @Test
    void subscribeNativeRejectsInvalidTokensAndAServerWithoutFcm() {
        assertThatThrownBy(() -> service.subscribeNative("ana@test.com", "https://evil.example/x"))
                .isInstanceOf(BusinessException.class);
        when(sender.isNativeEnabled()).thenReturn(false);
        assertThatThrownBy(() -> service.subscribeNative("ana@test.com", FCM_TOKEN))
                .isInstanceOf(BusinessException.class);
        verify(subscriptions, never()).save(any());
    }

    @Test
    void testNotificationReachesTheAppDevice() {
        String endpoint = FcmSender.endpointFor(FCM_TOKEN);
        when(subscriptions.findByEndpoint(endpoint)).thenReturn(Optional.of(PushSubscription.builder().id(9L)
                .user(ana).endpoint(endpoint).p256dh("fcm").auth("fcm").build()));
        when(sender.send(org.mockito.ArgumentMatchers.eq(endpoint), any(), any(), any(),
                org.mockito.ArgumentMatchers.anyInt(), any())).thenReturn(WebPushSender.Result.SENT);

        service.testNotification("ana@test.com", endpoint);

        verify(sender).send(org.mockito.ArgumentMatchers.eq(endpoint), any(), any(), any(),
                org.mockito.ArgumentMatchers.anyInt(), any());
    }
}
