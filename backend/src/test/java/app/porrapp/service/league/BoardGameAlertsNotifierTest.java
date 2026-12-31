package app.porrapp.service.league;

import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.PushNotificationLogService;
import app.porrapp.service.notification.WebPushSender;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import tools.jackson.databind.json.JsonMapper;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BoardGameAlertsNotifierTest {

    private final LeagueRepository leagues = mock(LeagueRepository.class);
    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final MembershipRepository memberships = mock(MembershipRepository.class);
    private final PushSubscriptionRepository subscriptions = mock(PushSubscriptionRepository.class);
    private final WebPushSender sender = mock(WebPushSender.class);
    private final PushNotificationLogService notificationLog = mock(PushNotificationLogService.class);
    private final BoardGameAlertsNotifier notifier = new BoardGameAlertsNotifier(leagues, users, memberships,
            new LeaguePushDelivery(subscriptions, sender, JsonMapper.builder().build(), notificationLog));

    private final League league = League.builder().id(5L).name("Los del barrio").joinCode("BARRIO").build();
    private final UserAccount ana = user(1L, "Ana");
    private final UserAccount luis = user(2L, "Luis");
    private final UserAccount starter = user(4L, "Pepe");
    private final ScoreDayStartedEvent started = new ScoreDayStartedEvent(5L, 4L);

    @BeforeEach
    void setUp() {
        when(sender.isEnabled()).thenReturn(true);
        when(leagues.findById(5L)).thenReturn(Optional.of(league));
        when(users.findById(4L)).thenReturn(Optional.of(starter));
        when(memberships.findByLeagueId(5L)).thenReturn(List.of(member(ana), member(luis), member(starter)));
        when(subscriptions.findByUserIdIn(any())).thenAnswer(inv -> {
            Collection<Long> ids = inv.getArgument(0);
            return List.of(device(ana, "a"), device(luis, "l"), device(starter, "s")).stream()
                    .filter(d -> ids.contains(d.getUser().getId()))
                    .toList();
        });
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenReturn(WebPushSender.Result.SENT);
    }

    @Test
    void aStartedGameDayNotifiesTheOtherMembersButNotWhoStartedIt() {
        assertThat(notifier.notifyDayStarted(started)).isEqualTo(2);

        ArgumentCaptor<String> payload = ArgumentCaptor.forClass(String.class);
        verify(sender, times(2)).send(anyString(), anyString(), anyString(), payload.capture(), anyInt(), anyLong());
        assertThat(payload.getValue()).contains("Ha empezado un día de juego").contains("Pepe")
                .contains("Los del barrio").contains("score-day-5");
        verify(sender, never()).send(eq("https://push.test/s"), anyString(), anyString(), anyString(), anyInt(), anyLong());
    }

    @Test
    void anIdleNightAsksOnlyWhoPlayedAndIsStillInTheLeague() {
        assertThat(notifier.notifyNightIdle(new BoardNightIdleEvent(5L, java.util.Set.of(1L, 4L, 99L)))).isEqualTo(2);
        verify(sender, never()).send(eq("https://push.test/l"), anyString(), anyString(), anyString(), anyInt(), anyLong());

        ana.setBoardGameAlertsEnabled(false);
        assertThat(notifier.notifyNightIdle(new BoardNightIdleEvent(5L, java.util.Set.of(1L)))).isZero();
    }

    @Test
    void whoTurnedOffBoardGameAlertsIsNotNotified() {
        ana.setBoardGameAlertsEnabled(false);

        assertThat(notifier.notifyDayStarted(started)).isEqualTo(1);
        verify(sender, never()).send(eq("https://push.test/a"), anyString(), anyString(), anyString(), anyInt(), anyLong());
        verify(notificationLog).record(eq(2L), any(), any());
    }

    @Test
    void theOtherPreferencesDoNotSilenceBoardGameAlerts() {
        ana.setMatchRemindersEnabled(false);
        ana.setMemberJoinedAlertsEnabled(false);
        ana.setMatchdayFinishedAlertsEnabled(false);
        ana.setPokerAlertsEnabled(false);

        assertThat(notifier.notifyDayStarted(started)).isEqualTo(2);
        verify(notificationLog).record(eq(1L), any(), any());
    }

    @Test
    void sendsNothingWhenPushIsNotConfigured() {
        when(sender.isEnabled()).thenReturn(false);

        assertThat(notifier.notifyDayStarted(started)).isZero();
        verify(sender, never()).send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong());
    }

    @Test
    void aPushFailureIsSwallowed() {
        when(sender.send(anyString(), anyString(), anyString(), anyString(), anyInt(), anyLong()))
                .thenThrow(new IllegalStateException("push caído"));

        assertThatCode(() -> notifier.onDayStarted(started)).doesNotThrowAnyException();
    }

    private static UserAccount user(Long id, String name) {
        return UserAccount.builder().id(id).googleEmail(name.toLowerCase() + "@test.com").participantName(name).build();
    }

    private Membership member(UserAccount user) {
        return Membership.builder().id(new Membership.MembershipId(user.getId(), league.getId()))
                .user(user).league(league).build();
    }

    private static PushSubscription device(UserAccount user, String key) {
        return PushSubscription.builder().user(user).endpoint("https://push.test/" + key).p256dh("p").auth("x").build();
    }
}
