package app.porrapp.service.league;

import app.porrapp.model.UserAccount;
import app.porrapp.repository.UserAccountRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.Set;
import java.util.stream.Collectors;

/**
 * Envía por push los avisos de las ligas de póker (torneo convocado, torneo que empieza y cambios del
 * reloj de ciegas) a quienes tienen activados los avisos de póker, fuera de la petición y después de
 * confirmar el cambio.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class PokerAlertsNotifier {

    private final UserAccountRepository userAccountRepository;
    private final LeaguePushDelivery delivery;

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onPokerNotification(PokerNotificationEvent event) {
        try {
            notifyPoker(event);
        } catch (RuntimeException e) {
            log.error("No se pudo enviar el aviso de póker: {}", e.getMessage(), e);
        }
    }

    /** @return usuarios a los que ha llegado el aviso en al menos un dispositivo */
    int notifyPoker(PokerNotificationEvent event) {
        if (!delivery.isEnabled()) return 0;
        int ttl = (int) Math.min(LeaguePushDelivery.TTL_SECONDS,
                (event.expiresAt() - System.currentTimeMillis()) / 1000);
        if (ttl <= 0) return 0;
        Set<Long> recipients = userAccountRepository.findAllById(event.recipients()).stream()
                .filter(UserAccount::isPokerAlertsEnabled)
                .map(UserAccount::getId).collect(Collectors.toSet());
        return recipients.isEmpty() ? 0 : delivery.deliver(recipients, event.message(), ttl);
    }
}
