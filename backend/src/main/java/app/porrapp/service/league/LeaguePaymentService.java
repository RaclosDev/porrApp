package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

/** Updates the membership and its predictions together after the caller checks league administration. */
@Service
@RequiredArgsConstructor
public class LeaguePaymentService {
    /** Quitar un pago marcado hace menos es corregir un toque de más, no dejar de estar pagado. */
    static final Duration MISTAKE_WINDOW = Duration.ofHours(24);

    private final MembershipRepository membershipRepository;
    private final PredictionRepository predictionRepository;

    @Transactional
    public void setPayment(Long leagueId, Long userId, String status, UserAccount markedBy) {
        Membership membership = membershipRepository.findById(new Membership.MembershipId(userId, leagueId))
                .orElseThrow(() -> BusinessException.notFound("Membresía no encontrada"));
        String normalized = "PAID".equalsIgnoreCase(status) ? "PAID" : "PENDING";
        boolean wasPaid = PaymentRule.PAID.equalsIgnoreCase(membership.getPaymentStatus());
        if (wasPaid != PaymentRule.PAID.equals(normalized)) noteChange(membership, wasPaid, Instant.now());
        membership.setPaymentStatus(normalized);
        membershipRepository.save(membership);
        predictionRepository.markPayment(userId, leagueId, normalized, markedBy);
    }

    /** Apunta desde cuándo está pagado o sin pagar; deshacer un pago recién marcado lo deja como estaba. */
    private static void noteChange(Membership membership, boolean wasPaid, Instant now) {
        if (!wasPaid) {
            membership.setUnpaidBefore(membership.getUnpaidSince());
            membership.setUnpaidSince(null);
            membership.setPaidSince(now);
            return;
        }
        boolean mistake = membership.getPaidSince() != null
                && membership.getPaidSince().isAfter(now.minus(MISTAKE_WINDOW));
        membership.setUnpaidSince(mistake ? membership.getUnpaidBefore() : now);
        membership.setPaidSince(null);
        membership.setUnpaidBefore(null);
    }
}
