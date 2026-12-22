package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

class LeaguePaymentServiceTest {
    @Test
    void paymentAndReversalUpdateMembershipAndEveryEditionTogether() {
        var memberships = mock(MembershipRepository.class);
        var predictions = mock(PredictionRepository.class);
        var member = Membership.builder().paymentStatus("PENDING").build();
        var admin = UserAccount.builder().id(1L).build();
        when(memberships.findById(new Membership.MembershipId(2L, 3L))).thenReturn(Optional.of(member));
        var service = new LeaguePaymentService(memberships, predictions);

        service.setPayment(3L, 2L, "PAID", admin);

        assertThat(member.getPaymentStatus()).isEqualTo("PAID");
        verify(predictions).markPayment(2L, 3L, "PAID", admin);

        service.setPayment(3L, 2L, "PENDING", admin);

        assertThat(member.getPaymentStatus()).isEqualTo("PENDING");
        verify(memberships, times(2)).save(member);
        verify(predictions).markPayment(2L, 3L, "PENDING", admin);
    }

    @Test
    void missingMembershipDoesNotWritePredictions() {
        var memberships = mock(MembershipRepository.class);
        var predictions = mock(PredictionRepository.class);
        var service = new LeaguePaymentService(memberships, predictions);
        assertThatThrownBy(() -> service.setPayment(3L, 2L, "PAID", null))
                .isInstanceOf(BusinessException.class);
        verifyNoInteractions(predictions);
    }
}
