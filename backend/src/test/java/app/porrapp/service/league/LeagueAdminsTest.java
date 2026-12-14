package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class LeagueAdminsTest {

    private static final String FORBIDDEN = "Solo el administrador puede cambiar el cierre";

    private final LeagueRepository leagues = mock(LeagueRepository.class);
    private final UserAccount creator = UserAccount.builder().id(1L).googleEmail("crea@porrapp.test").build();
    private final UserAccount coAdmin = UserAccount.builder().id(2L).googleEmail("coadmin@porrapp.test").build();
    private final UserAccount organizer = UserAccount.builder().id(3L).googleEmail("organiza@porrapp.test").build();
    private final League league = League.builder().id(9L).name("Sábados").adminUser(creator)
            .privilegedMemberships(List.of(
                    Membership.builder().user(coAdmin).role("ADMIN").build(),
                    Membership.builder().user(organizer).role("ORGANIZER").build()))
            .build();

    private static void assertRejected(Runnable call, HttpStatus status, String message) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(BusinessException.class, e -> {
            assertThat(e.getStatus()).isEqualTo(status);
            assertThat(e).hasMessage(message);
        });
    }

    @Test
    void theCreatorAndTheOtherAdminsGetTheLeague() {
        when(leagues.findById(9L)).thenReturn(Optional.of(league));

        assertThat(LeagueAdmins.require(leagues, 9L, "crea@porrapp.test")).isSameAs(league);
        assertThat(LeagueAdmins.require(leagues, 9L, "COADMIN@porrapp.test", FORBIDDEN)).isSameAs(league);
        assertThat(LeagueAdmins.require(league, "coadmin@porrapp.test", FORBIDDEN)).isSameAs(league);
        assertThat(LeagueAdmins.require(league, 1L, FORBIDDEN)).isSameAs(league);
        assertThat(LeagueAdmins.require(league, 2L, FORBIDDEN)).isSameAs(league);
    }

    @Test
    void aMissingLeagueIsNotFoundBeforeAnyPermissionIsLookedAt() {
        when(leagues.findById(9L)).thenReturn(Optional.empty());

        assertRejected(() -> LeagueAdmins.require(leagues, 9L, "crea@porrapp.test"),
                HttpStatus.NOT_FOUND, "Liga no encontrada");
        assertRejected(() -> LeagueAdmins.require(leagues, 9L, "crea@porrapp.test", FORBIDDEN),
                HttpStatus.NOT_FOUND, "Liga no encontrada");
    }

    @Test
    void whoDoesNotAdministerIsForbiddenWithTheTextOfEachCaller() {
        when(leagues.findById(9L)).thenReturn(Optional.of(league));

        assertRejected(() -> LeagueAdmins.require(leagues, 9L, "otro@porrapp.test"),
                HttpStatus.FORBIDDEN, "No tienes permiso para administrar esta liga.");
        assertRejected(() -> LeagueAdmins.require(leagues, 9L, "otro@porrapp.test", FORBIDDEN),
                HttpStatus.FORBIDDEN, FORBIDDEN);
        assertRejected(() -> LeagueAdmins.require(league, "organiza@porrapp.test", FORBIDDEN),
                HttpStatus.FORBIDDEN, FORBIDDEN);
        assertRejected(() -> LeagueAdmins.require(league, 3L, FORBIDDEN), HttpStatus.FORBIDDEN, FORBIDDEN);
        assertRejected(() -> LeagueAdmins.require(league, 77L, FORBIDDEN), HttpStatus.FORBIDDEN, FORBIDDEN);
    }

    @Test
    void nobodyAdministersWithoutIdentityOrWithoutLeague() {
        assertRejected(() -> LeagueAdmins.require(league, (String) null, FORBIDDEN), HttpStatus.FORBIDDEN, FORBIDDEN);
        assertRejected(() -> LeagueAdmins.require(league, (Long) null, FORBIDDEN), HttpStatus.FORBIDDEN, FORBIDDEN);
        assertRejected(() -> LeagueAdmins.require((League) null, "crea@porrapp.test", FORBIDDEN),
                HttpStatus.FORBIDDEN, FORBIDDEN);
        assertRejected(() -> LeagueAdmins.require((League) null, 1L, FORBIDDEN), HttpStatus.FORBIDDEN, FORBIDDEN);
    }
}
