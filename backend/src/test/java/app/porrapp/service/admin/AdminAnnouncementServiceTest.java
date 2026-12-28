package app.porrapp.service.admin;

import app.porrapp.dto.AdminAnnouncementRequest;
import app.porrapp.dto.AdminAnnouncementResult;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.json.JsonMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminAnnouncementServiceTest {

    private static final Instant NOW = Instant.parse("2026-11-20T10:00:00Z");
    private static final String ADMIN = "boss@example.com";

    private final LeagueRepository leagues = mock(LeagueRepository.class);
    private final MembershipRepository memberships = mock(MembershipRepository.class);
    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final WebPushSender sender = mock(WebPushSender.class);
    private final PushNotificationLogService notificationLog = mock(PushNotificationLogService.class);
    private final MutableClock clock = new MutableClock(NOW);
    private final AdminAnnouncementService service = new AdminAnnouncementService(leagues, memberships,
            subscriptions, sender, JsonMapper.builder().build(), notificationLog, clock);

    private final League barrio = League.builder().id(1L).name("Barrio").joinCode("BARRIO").build();
    private final League oficina = League.builder().id(2L).name("Oficina").joinCode("OFI").build();
    private final UserAccount ana = user(10L);
    private final UserAccount luis = user(11L);

    @BeforeEach
    void setUp() {
        when(sender.isEnabled()).thenReturn(true);
        when(leagues.findAllById(any())).thenAnswer(inv -> {
            Collection<?> ids = inv.getArgument(0);
            return List.of(barrio, oficina).stream().filter(l -> ids.contains(l.getId())).toList();
        });
        // Ana está en las dos ligas: recibe el aviso una sola vez.
        when(memberships.findByLeagueId(1L)).thenReturn(List.of(member(ana, barrio), member(luis, barrio)));
        when(memberships.findByLeagueId(2L)).thenReturn(List.of(member(ana, oficina)));
    }

    @Test
    void sendsOncePerDeviceAndCountsEachOutcome() {
        when(subscriptions.findByUserIdIn(Set.of(10L, 11L))).thenReturn(List.of(
                device(ana, "https://push/ana-movil"), device(ana, "https://push/ana-pc"),
                device(luis, "https://push/luis"), device(luis, "https://push/luis-viejo")));
        answer("https://push/ana-movil", WebPushSender.Result.SENT);
        answer("https://push/ana-pc", WebPushSender.Result.QUEUED);
        answer("https://push/luis", WebPushSender.Result.SENT);
        answer("https://push/luis-viejo", WebPushSender.Result.GONE);

        AdminAnnouncementResult result = service.send(ADMIN,
                new AdminAnnouncementRequest(List.of(1L, 2L, 1L), "  Novedad  ", "Ya podéis\r\nhacer predicciones."));

        assertThat(result).isEqualTo(new AdminAnnouncementResult(2, 2, 4, 2, 1, 1));
        verify(subscriptions).deleteByEndpoint("https://push/luis-viejo");
        ArgumentCaptor<PushMessage> message = ArgumentCaptor.forClass(PushMessage.class);
        verify(notificationLog).record(eq(10L), message.capture(), eq(NOW));
        verify(notificationLog).record(eq(11L), any(), eq(NOW));
        assertThat(message.getValue().title()).isEqualTo("Novedad");
        assertThat(message.getValue().body()).isEqualTo("Ya podéis\nhacer predicciones.");
        // Sin destino, el aviso abre el inicio.
        assertThat(message.getValue().url()).isEqualTo("/");
        verify(sender).send(eq("https://push/luis"), anyString(), anyString(),
                contains("\"title\":\"Novedad\""), eq(AdminAnnouncementService.TTL_SECONDS), eq(11L));
    }

    @Test
    void opensTheChosenScreenInTheLeagueOfEachRecipient() {
        when(subscriptions.findByUserIdIn(Set.of(10L, 11L))).thenReturn(List.of(
                device(ana, "https://push/ana"), device(luis, "https://push/luis")));
        answer("https://push/ana", WebPushSender.Result.SENT);
        answer("https://push/luis", WebPushSender.Result.SENT);
        // Luis solo está en Barrio; Ana, en las dos.
        when(memberships.findByLeagueId(2L)).thenReturn(List.of(member(ana, oficina)));
        when(memberships.findByLeagueId(1L)).thenReturn(List.of(member(luis, barrio)));

        service.send(ADMIN, new AdminAnnouncementRequest(List.of(1L, 2L), "Hall of Fame", "Ya está.",
                " /poker/salon-de-la-fama "));

        verify(sender).send(eq("https://push/ana"), anyString(), anyString(),
                contains("\"url\":\"/poker/salon-de-la-fama?group=2\""), anyInt(), eq(10L));
        verify(sender).send(eq("https://push/luis"), anyString(), anyString(),
                contains("\"url\":\"/poker/salon-de-la-fama?group=1\""), anyInt(), eq(11L));
        ArgumentCaptor<PushMessage> logged = ArgumentCaptor.forClass(PushMessage.class);
        verify(notificationLog).record(eq(11L), logged.capture(), eq(NOW));
        assertThat(logged.getValue().url()).isEqualTo("/poker/salon-de-la-fama?group=1");
    }

    @Test
    void androidOnlyWithoutLeaguesGoesToEveryPhoneWithTheApp() {
        when(subscriptions.findAndroidAppDevices()).thenReturn(List.of(device(ana, "fcm-token:ana")));
        answer("fcm-token:ana", WebPushSender.Result.SENT);

        AdminAnnouncementResult result = service.send(ADMIN, new AdminAnnouncementRequest(List.of(), "Testers", "Texto",
                "/tester-android?liga=ABCD2345", true));

        assertThat(result).isEqualTo(new AdminAnnouncementResult(0, 1, 1, 1, 0, 0));
        verify(sender).send(eq("fcm-token:ana"), anyString(), anyString(),
                contains("\"url\":\"/tester-android?liga=ABCD2345\""), anyInt(), eq(10L));
        verify(subscriptions, never()).findByUserIdIn(any());
    }

    @Test
    void androidOnlyWithLeaguesSkipsBrowsersAndKeepsTheInvitedLeague() {
        when(subscriptions.findByUserIdIn(Set.of(10L, 11L))).thenReturn(List.of(
                device(ana, "fcm-token:ana"), device(ana, "https://push/ana-pc"), device(luis, "https://push/luis")));
        answer("fcm-token:ana", WebPushSender.Result.SENT);

        AdminAnnouncementResult result = service.send(ADMIN, new AdminAnnouncementRequest(List.of(1L), "Testers", "Texto",
                "/tester-android?liga=ABCD2345", true));

        assertThat(result.devices()).isEqualTo(1);
        assertThat(result.sent()).isEqualTo(1);
        verify(sender).send(eq("fcm-token:ana"), anyString(), anyString(),
                contains("\"url\":\"/tester-android?liga=ABCD2345\""), anyInt(), eq(10L));
    }

    @Test
    void rejectsDestinationsThatAreNotAppScreens() {
        for (String path : List.of("https://evil.example/x", "//evil.example", "/poker?group=3", "poker",
                "/poker/../admin", "/" + "a".repeat(AdminAnnouncementService.MAX_PATH))) {
            assertBadRequest(new AdminAnnouncementRequest(List.of(1L), "Título", "Texto", path));
        }
        verify(sender, never()).send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong());
    }

    private List<PushSubscription> devices(int count) {
        return java.util.stream.IntStream.range(0, count)
                .mapToObj(i -> device(i % 2 == 0 ? ana : luis, "https://push/d" + i)).toList();
    }

    @Test
    void sendsToSeveralDevicesAtTheSameTimeAndOffTheRequestThread() throws Exception {
        // Tres envíos que solo terminan si coinciden en el tiempo: en serie la barrera nunca se completa.
        CyclicBarrier together = new CyclicBarrier(3);
        AtomicReference<String> sendingThread = new AtomicReference<>();
        when(subscriptions.findByUserIdIn(Set.of(10L, 11L))).thenReturn(devices(3));
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong())).thenAnswer(call -> {
            sendingThread.set(Thread.currentThread().getName());
            together.await(5, TimeUnit.SECONDS);
            return WebPushSender.Result.SENT;
        });

        AdminAnnouncementResult result = service.send(ADMIN,
                new AdminAnnouncementRequest(List.of(1L), "Título", "Texto"));

        assertThat(result).isEqualTo(new AdminAnnouncementResult(1, 2, 3, 3, 0, 0));
        assertThat(sendingThread.get()).isNotEqualTo(Thread.currentThread().getName());
    }

    @Test
    void stopsWaitingAfterTheBudgetAndCountsTheUnfinishedAsRetryingWithoutCancellingThem() throws Exception {
        CountDownLatch hung = new CountDownLatch(1);
        CountDownLatch finishedInBackground = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        AdminAnnouncementService limited = new AdminAnnouncementService(leagues, memberships, subscriptions, sender,
                JsonMapper.builder().build(), notificationLog, clock, pool, Duration.ofMillis(300));
        when(subscriptions.findByUserIdIn(Set.of(10L, 11L))).thenReturn(devices(3));
        when(sender.send(eq("https://push/d1"), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenAnswer(call -> {
                    hung.await(10, TimeUnit.SECONDS);
                    finishedInBackground.countDown();
                    return WebPushSender.Result.SENT;
                });
        when(sender.send(eq("https://push/d0"), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.SENT);
        when(sender.send(eq("https://push/d2"), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.GONE);
        try {
            long start = System.nanoTime();
            AdminAnnouncementResult result = limited.send(ADMIN,
                    new AdminAnnouncementRequest(List.of(1L), "Título", "Texto"));
            long elapsedMs = Duration.ofNanos(System.nanoTime() - start).toMillis();

            assertThat(elapsedMs).isLessThan(3_000L);
            // d0 enviado, d2 caducado (fallido y borrado), d1 sigue en curso: cuenta como «en reintento».
            assertThat(result).isEqualTo(new AdminAnnouncementResult(1, 2, 3, 1, 1, 1));
            verify(subscriptions).deleteByEndpoint("https://push/d2");
            verify(notificationLog).record(eq(10L), any(), eq(NOW));
            verify(notificationLog, never()).record(eq(11L), any(), any());

            hung.countDown();
            assertThat(finishedInBackground.await(5, TimeUnit.SECONDS)).isTrue();
        } finally {
            hung.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void aSendThatThrowsCountsAsFailedAndTheRestStillGoOut() {
        when(subscriptions.findByUserIdIn(Set.of(10L, 11L))).thenReturn(devices(2));
        when(sender.send(eq("https://push/d0"), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenThrow(new IllegalStateException("boom"));
        answer("https://push/d1", WebPushSender.Result.SENT);

        AdminAnnouncementResult result = service.send(ADMIN, new AdminAnnouncementRequest(List.of(1L), "Título", "Texto"));

        assertThat(result).isEqualTo(new AdminAnnouncementResult(1, 2, 2, 1, 0, 1));
    }

    @Test
    void rejectsEmptyOrTooLongTextsAndBadLeagueLists() {
        assertBadRequest(new AdminAnnouncementRequest(List.of(1L), " ", "Texto"));
        assertBadRequest(new AdminAnnouncementRequest(List.of(1L), "Título", "\n\t"));
        assertBadRequest(new AdminAnnouncementRequest(List.of(1L),
                "x".repeat(AdminAnnouncementService.MAX_TITLE + 1), "Texto"));
        assertBadRequest(new AdminAnnouncementRequest(List.of(1L), "Título",
                "x".repeat(AdminAnnouncementService.MAX_BODY + 1)));
        assertBadRequest(new AdminAnnouncementRequest(List.of(), "Título", "Texto"));
        assertBadRequest(new AdminAnnouncementRequest(null, "Título", "Texto"));
        assertBadRequest(new AdminAnnouncementRequest(
                LongStream.rangeClosed(1, AdminAnnouncementService.MAX_LEAGUES + 1).boxed().toList(), "Título", "Texto"));
        assertBadRequest(new AdminAnnouncementRequest(List.of(1L, 99L), "Título", "Texto"));
        assertBadRequest(null);
        verify(sender, never()).send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong());
    }

    @Test
    void emojisCountAsOneCharacterAndTitlesLoseLineBreaks() {
        String trophies = "🏆".repeat(AdminAnnouncementService.MAX_TITLE);
        assertThat(AdminAnnouncementService.clean(trophies, AdminAnnouncementService.MAX_TITLE, false, "El título"))
                .isEqualTo(trophies);
        assertThat(AdminAnnouncementService.clean("Hola\nmundo", 60, false, "El título")).isEqualTo("Hola mundo");
        assertThat(AdminAnnouncementService.clean("a\n\n\n\nb", 60, true, "El texto")).isEqualTo("a\n\nb");
    }

    @Test
    void limitsSendsPerAdminWithinTheWindow() {
        when(subscriptions.findByUserIdIn(any())).thenReturn(List.of());
        var request = new AdminAnnouncementRequest(List.of(1L), "Título", "Texto");
        for (int i = 0; i < AdminAnnouncementService.MAX_SENDS_PER_WINDOW; i++) service.send(ADMIN, request);

        assertThatThrownBy(() -> service.send(ADMIN, request))
                .isInstanceOfSatisfying(BusinessException.class,
                        e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));

        clock.advance(AdminAnnouncementService.WINDOW.plusSeconds(1));
        assertThat(service.send(ADMIN, request).members()).isEqualTo(2);
    }

    @Test
    void refusesWhenPushIsNotConfigured() {
        when(sender.isEnabled()).thenReturn(false);

        assertThatThrownBy(() -> service.send(ADMIN, new AdminAnnouncementRequest(List.of(1L), "Título", "Texto")))
                .isInstanceOfSatisfying(BusinessException.class,
                        e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.CONFLICT));
    }

    private void answer(String endpoint, WebPushSender.Result result) {
        when(sender.send(eq(endpoint), anyString(), anyString(), anyString(), anyInt(), anyLong())).thenReturn(result);
    }

    private void assertBadRequest(AdminAnnouncementRequest request) {
        assertThatThrownBy(() -> service.send(ADMIN, request))
                .isInstanceOfSatisfying(BusinessException.class,
                        e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    private static UserAccount user(Long id) {
        return UserAccount.builder().id(id).googleEmail(id + "@test").participantName("u" + id).build();
    }

    private static Membership member(UserAccount user, League league) {
        return Membership.builder().id(new Membership.MembershipId(user.getId(), league.getId()))
                .user(user).league(league).build();
    }

    private static PushSubscription device(UserAccount user, String endpoint) {
        return PushSubscription.builder().user(user).endpoint(endpoint).p256dh("k").auth("a").build();
    }

    private static final class MutableClock extends Clock {
        private Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
