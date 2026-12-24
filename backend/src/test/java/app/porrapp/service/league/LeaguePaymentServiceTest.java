package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Duration;
import java.time.Instant;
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

    /** Cómo estaba, hace cuántas horas se marcó pagado, y si al quitarlo vuelve a lo de antes o cuenta desde ahora. */
    @ParameterizedTest
    @CsvSource({"never,0,before", "never,23,before", "never,25,now", "december,0,before", "december,23,before",
            "december,25,now", "never,,now"})
    void undoingAPaymentMarkedByMistakeLeavesItAsItWas(String start, Integer hoursPaid, String expected) {
        var memberships = mock(MembershipRepository.class);
        Instant before = "never".equals(start) ? null : Instant.parse("2026-12-05T10:00:00Z");
        var member = Membership.builder().paymentStatus("PENDING").unpaidSince(before).build();
        when(memberships.findById(any())).thenReturn(Optional.of(member));
        var service = new LeaguePaymentService(memberships, mock(PredictionRepository.class));

        service.setPayment(3L, 2L, "PAID", null);
        assertThat(member.getUnpaidSince()).isNull();
        // Repetirlo (doble toque o reintento) no olvida lo de antes.
        service.setPayment(3L, 2L, "PAID", null);
        // Sin horas: pagado desde antes de guardar cuándo.
        member.setPaidSince(hoursPaid == null ? null : Instant.now().minus(Duration.ofHours(hoursPaid)));
        Instant undone = Instant.now();
        service.setPayment(3L, 2L, "PENDING", null);
        service.setPayment(3L, 2L, "PENDING", null);

        if ("before".equals(expected)) assertThat(member.getUnpaidSince()).isEqualTo(before);
        else assertThat(member.getUnpaidSince()).isBetween(undone, Instant.now());
        assertThat(member.getPaidSince()).isNull();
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
