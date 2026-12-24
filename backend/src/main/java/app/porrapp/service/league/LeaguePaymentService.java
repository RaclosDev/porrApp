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
    /** Un pago quitado antes puede ser un toque de más: solo cuenta mientras estuvo puesto. */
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

    /**
     * Apunta desde cuándo está pagado o sin pagar. De un pago que duró poco se guarda también cuándo empezó y lo que
     * había antes: así no vale para lo que ya había acabado, pero sí para lo que acabó mientras estuvo puesto.
     */
    private static void noteChange(Membership membership, boolean wasPaid, Instant now) {
        if (!wasPaid) {
            if (membership.getPaidSince() == null) membership.setUnpaidBefore(membership.getUnpaidSince());
            membership.setUnpaidSince(null);
            membership.setPaidSince(now);
            return;
        }
        membership.setUnpaidSince(now);
        if (membership.getPaidSince() != null && membership.getPaidSince().isAfter(now.minus(MISTAKE_WINDOW))) return;
        membership.setPaidSince(null);
        membership.setUnpaidBefore(null);
    }
}
