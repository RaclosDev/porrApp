package app.porrapp.service.league;

import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MemberJoinedNotifierTest {

    private final LeagueRepository leagues = mock(LeagueRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final MembershipRepository memberships = mock(MembershipRepository.class);
    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final WebPushSender sender = mock(WebPushSender.class);
    private final ObjectMapper json = JsonMapper.builder().build();
    private final PushNotificationLogService notificationLog = mock(PushNotificationLogService.class);
    private final MemberJoinedNotifier notifier = new MemberJoinedNotifier(leagues, users, memberships,
            new LeaguePushDelivery(subscriptions, sender, json, notificationLog));

    private final League league = League.builder().id(5L).name("Los del barrio").joinCode("BARRIO").build();
    private final UserAccount ana = user(1L, "Ana", true);
    private final UserAccount luis = user(2L, "Luis", true);
    private final UserAccount muted = user(3L, "Marta", false);
    private final UserAccount newcomer = user(4L, "Pepe", true);
    private final MemberJoinedLeagueEvent joined = new MemberJoinedLeagueEvent(5L, 4L);

    @BeforeEach
    void setUp() {
        when(sender.isEnabled()).thenReturn(true);
        when(leagues.findById(5L)).thenReturn(Optional.of(league));
        when(users.findById(4L)).thenReturn(Optional.of(newcomer));
        when(memberships.findByLeagueId(5L))
                .thenReturn(List.of(member(ana), member(luis), member(muted), member(newcomer)));
        when(subscriptions.findByUserIdIn(any())).thenAnswer(inv -> {
            Collection<Long> ids = inv.getArgument(0);
            return List.of(device(ana, "a"), device(luis, "l"), device(muted, "m"), device(newcomer, "n")).stream()
                    .filter(d -> ids.contains(d.getUser().getId()))
                    .toList();
        });
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong()))
                .thenReturn(WebPushSender.Result.SENT);
    }

    @Test
    void notifiesTheOtherMembersButNotTheNewcomer() {
        assertThat(notifier.notifyMembers(joined)).isEqualTo(2);

        verify(sender).send(eq("https://push.test/a"), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
        verify(sender).send(eq("https://push.test/l"), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
        verify(sender, never()).send(eq("https://push.test/n"), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
        verify(notificationLog).record(eq(1L), argThat(m -> m.body().startsWith("Pepe se ha unido a Los del barrio")), any());
        verify(notificationLog).record(eq(2L), any(), any());
        verify(notificationLog, never()).record(eq(4L), any(), any());
    }

    @Test
    void aRepeatedLeagueIsAnnouncedToItsMembersButNotToWhoRepeatedIt() {
        assertThat(notifier.notifyRepeated(new LeagueRepeatedEvent(5L, 1L, "2026/27"))).isEqualTo(2);

        verify(sender, never()).send(eq("https://push.test/a"), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
        verify(sender, never()).send(eq("https://push.test/m"), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
        verify(notificationLog).record(eq(2L), argThat(m -> m.title().equals("Nueva temporada de tu liga")
                && m.body().equals("Los del barrio sigue en la temporada 2026/27. Ya puedes hacer tus predicciones.")
                && m.url().equals("/?group=5")), any());
        verify(notificationLog).record(eq(4L), any(), any());
    }

    @Test
    void aRepeatedLeagueWithoutSeasonLabelStillReadsWell() {
        notifier.notifyRepeated(new LeagueRepeatedEvent(5L, 1L, null));

        verify(notificationLog).record(eq(2L),
                argThat(m -> m.body().startsWith("Los del barrio sigue en la temporada nueva.")), any());
    }

    @Test
    void aRepeatedLeaguePushFailureIsSwallowed() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong()))
                .thenThrow(new IllegalStateException("push caído"));

        assertThatCode(() -> notifier.onLeagueRepeated(new LeagueRepeatedEvent(5L, 1L, "2026")))
                .doesNotThrowAnyException();
    }

    @Test
    void whoReceivesALeagueIsTold() {
        Membership owner = Membership.builder().user(luis).league(league).role("ADMIN").build();
        when(memberships.findById(new Membership.MembershipId(2L, 5L))).thenReturn(Optional.of(owner));

        notifier.onLeagueTransferred(new LeagueTransferredEvent(5L, 2L));

        verify(notificationLog).record(eq(2L), argThat(m -> m.title().equals("Te han cedido una liga")
                && m.body().equals("«Los del barrio» ahora es tuya: la administras tú.")
                && m.url().equals("/?group=5")), any());
        verify(notificationLog, never()).record(eq(1L), any(), any());
    }

    @Test
    void respectsTheMemberJoinedPreference() {
        notifier.notifyMembers(joined);

        verify(sender, never()).send(eq("https://push.test/m"), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
    }

    @Test
    void neverNotifiesInAPublicLeague() {
        League global = League.builder().id(50L).name("Abierta")
                .joinCode("ABIERTA").publicLeague(true).build();
        when(leagues.findById(50L)).thenReturn(Optional.of(global));

        assertThat(notifier.notifyMembers(new MemberJoinedLeagueEvent(50L, 4L))).isZero();
        verify(sender, never()).send(anyString(), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
    }

    @Test
    void sendsNothingWhenPushIsNotConfigured() {
        when(sender.isEnabled()).thenReturn(false);

        assertThat(notifier.notifyMembers(joined)).isZero();
        verify(sender, never()).send(anyString(), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
    }

    @Test
    void forgetsDevicesThatNoLongerExist() {
        when(sender.send(eq("https://push.test/a"), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong()))
                .thenReturn(WebPushSender.Result.GONE);

        assertThat(notifier.notifyMembers(joined)).isEqualTo(1);
        verify(subscriptions).deleteByEndpoint("https://push.test/a");
    }

    @Test
    void aPushFailureIsSwallowed() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), org.mockito.ArgumentMatchers.anyLong()))
                .thenThrow(new IllegalStateException("push caído"));

        assertThatCode(() -> notifier.onMemberJoined(joined)).doesNotThrowAnyException();
    }

    @Test
    void payloadNamesTheNewcomerAndOpensTheLeagueWithItsOwnTag() {
        notifier.notifyMembers(joined);

        ArgumentCaptor<String> payload = ArgumentCaptor.forClass(String.class);
        verify(sender).send(eq("https://push.test/a"), anyString(), anyString(), payload.capture(), anyInt(), org.mockito.ArgumentMatchers.anyLong());
        Map<String, Object> message = json.readValue(payload.getValue(), new TypeReference<>() { });
        assertThat(message).containsEntry("title", "Nuevo miembro en tu liga")
                .containsEntry("body", "Pepe se ha unido a Los del barrio. Ya sois 4.")
                .containsEntry("url", "/?group=5")
                .containsEntry("tag", "member-joined-5");
    }

    @Test
    void pokerAndBoardGamePreferencesDoNotSilenceTheMemberJoinedAlert() {
        ana.setPokerAlertsEnabled(false);
        ana.setBoardGameAlertsEnabled(false);

        assertThat(notifier.notifyMembers(joined)).isEqualTo(2);
        verify(notificationLog).record(eq(1L), any(), any());
    }

    private static UserAccount user(Long id, String name, boolean alerts) {
        return UserAccount.builder().id(id).googleEmail(name.toLowerCase() + "@test.com").participantName(name)
                .memberJoinedAlertsEnabled(alerts).build();
    }

    private Membership member(UserAccount user) {
        return Membership.builder().id(new Membership.MembershipId(user.getId(), league.getId()))
                .user(user).league(league).build();
    }

    private static PushSubscription device(UserAccount user, String key) {
        return PushSubscription.builder().user(user).endpoint("https://push.test/" + key).p256dh("p").auth("x").build();
    }
}
