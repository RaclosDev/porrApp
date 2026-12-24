package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LeagueAccessTest {

    private final LeagueRepository leagues = mock(LeagueRepository.class);
    private final MembershipRepository memberships = mock(MembershipRepository.class);
    private final LeagueAccess access = new LeagueAccess(leagues, memberships);
    private final League poker = League.builder().id(9L).name("Sábados").kind(League.KIND_POKER).build();

    private void member(boolean belongs) {
        when(memberships.existsById(new Membership.MembershipId(7L, 9L))).thenReturn(belongs);
    }

    @Test
    void aMemberGetsTheLeagueOfItsKind() {
        member(true);
        when(leagues.findById(9L)).thenReturn(Optional.of(poker));

        assertThat(access.member(7L, 9L, League.KIND_POKER, false, "No encontrada")).isSameAs(poker);
        verify(leagues, never()).findWithLockById(9L);
    }

    @Test
    void lockingReadsTheLeagueWithItsRowLocked() {
        member(true);
        when(leagues.findWithLockById(9L)).thenReturn(Optional.of(poker));

        assertThat(access.member(7L, 9L, League.KIND_POKER, true, "No encontrada")).isSameAs(poker);
        verify(leagues, never()).findById(9L);
    }

    @Test
    void someoneKickedOutWhileWaitingForTheLockIsRejected() {
        when(memberships.existsById(new Membership.MembershipId(7L, 9L))).thenReturn(true, false);
        when(leagues.findWithLockById(9L)).thenReturn(Optional.of(poker));

        assertThatThrownBy(() -> access.member(7L, 9L, League.KIND_POKER, true, "No encontrada"))
                .isInstanceOf(BusinessException.class).hasMessage("No encontrada");
    }

    @Test
    void anOutsiderAMissingLeagueAndAnotherKindAllLookTheSame() {
        member(false);
        assertThatThrownBy(() -> access.member(7L, 9L, League.KIND_POKER, false, "No encontrada"))
                .isInstanceOf(BusinessException.class).hasMessage("No encontrada");
        verify(leagues, never()).findById(9L);

        member(true);
        when(leagues.findById(9L)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> access.member(7L, 9L, League.KIND_POKER, false, "No encontrada"))
                .isInstanceOf(BusinessException.class).hasMessage("No encontrada");

        when(leagues.findById(9L)).thenReturn(Optional.of(poker));
        assertThatThrownBy(() -> access.member(7L, 9L, League.KIND_SCOREBOARD, false, "No encontrada"))
                .isInstanceOf(BusinessException.class).hasMessage("No encontrada");
    }
}
