package app.porrapp.service.league;

import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.Membership;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.prediction.MatchReopenedEvent;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MatchReopenedNotifierTest {

    private final LeagueRepository leagues = mock(LeagueRepository.class);
    private final MatchRepository matches = mock(MatchRepository.class);
    private final MembershipRepository memberships = mock(MembershipRepository.class);
    private final LeaguePushDelivery delivery = mock(LeaguePushDelivery.class);
    private final MatchReopenedNotifier notifier =
            new MatchReopenedNotifier(leagues, matches, memberships, delivery);
    private final MatchReopenedEvent reopened = new MatchReopenedEvent(5L, 9L, 1L);

    @BeforeEach
    void setUp() {
        when(delivery.isEnabled()).thenReturn(true);
        when(leagues.findById(5L)).thenReturn(Optional.of(League.builder().id(5L).name("Los del barrio").build()));
        when(matches.findById(9L)).thenReturn(Optional.of(Match.builder().id(9L)
                .homeTeam(Team.builder().name("Norte").build()).awayTeam(Team.builder().name("Sur").build()).build()));
        when(memberships.findByLeagueId(5L)).thenReturn(List.of(member(1L, true), member(2L, true), member(3L, false)));
    }

    @Test
    void tellsEveryoneButWhoMovedItAndThoseWithoutMatchAlerts() {
        notifier.notifyMembers(reopened);

        verify(delivery).deliver(eq(Set.of(2L)), argThat((PushMessage message) ->
                message.body().equals("Norte - Sur vuelve a estar abierto en Los del barrio. Puedes cambiar tu predicción.")
                        && message.url().equals("/?group=5")));
    }

    @Test
    void sendsNothingWithoutPushOrWithoutAnyoneElse() {
        when(memberships.findByLeagueId(5L)).thenReturn(List.of(member(1L, true)));
        assertThat(notifier.notifyMembers(reopened)).isZero();
        when(delivery.isEnabled()).thenReturn(false);
        assertThat(notifier.notifyMembers(reopened)).isZero();
        verify(delivery, never()).deliver(any(), any());
    }

    @Test
    void aFailureNeverReachesWhoMovedTheMatch() {
        when(delivery.deliver(any(), any())).thenThrow(new IllegalStateException("push caído"));
        assertThatCode(() -> notifier.onMatchReopened(reopened)).doesNotThrowAnyException();
    }

    private static Membership member(Long id, boolean alerts) {
        UserAccount user = UserAccount.builder().id(id).googleEmail(id + "@test.invalid")
                .matchRemindersEnabled(alerts).build();
        return Membership.builder().id(new Membership.MembershipId(id, 5L)).user(user).build();
    }
}
