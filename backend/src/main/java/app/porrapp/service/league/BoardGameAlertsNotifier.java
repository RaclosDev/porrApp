package app.porrapp.service.league;

import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.PushMessage;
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
 * Envía por push los avisos de las ligas de juegos de mesa a quienes tienen activados los avisos de
 * juegos de mesa, fuera de la petición y después de confirmar el cambio.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class BoardGameAlertsNotifier {

    private final LeagueRepository leagueRepository;
    private final UserAccountRepository userAccountRepository;
    private final MembershipRepository membershipRepository;
    private final LeaguePushDelivery delivery;

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onDayStarted(ScoreDayStartedEvent event) {
        try {
            int sent = notifyDayStarted(event);
            if (sent > 0) log.info("Aviso de día de juego de la liga {} enviado a {} usuarios", event.leagueId(), sent);
        } catch (RuntimeException e) {
            log.error("No se pudo avisar del día de juego de la liga {}: {}", event.leagueId(), e.getMessage(), e);
        }
    }

    /**
     * Avisa a los demás miembros de una liga de juegos de mesa de que ha empezado un día de juego, para que
     * sigan la partida desde el móvil.
     *
     * @return usuarios a los que ha llegado el aviso en al menos un dispositivo
     */
    int notifyDayStarted(ScoreDayStartedEvent event) {
        if (!delivery.isEnabled()) return 0;
        League league = leagueRepository.findById(event.leagueId()).orElse(null);
        if (league == null) return 0;
        UserAccount starter = userAccountRepository.findById(event.userId()).orElse(null);
        Set<Long> recipients = membershipRepository.findByLeagueId(league.getId()).stream()
                .map(Membership::getUser)
                .filter(user -> user != null && !user.getId().equals(event.userId())
                        && user.isBoardGameAlertsEnabled())
                .map(UserAccount::getId)
                .collect(Collectors.toSet());
        if (recipients.isEmpty()) return 0;

        String who = starter == null || starter.getParticipantName() == null || starter.getParticipantName().isBlank()
                ? "Alguien" : starter.getParticipantName().trim();
        return delivery.deliver(recipients, new PushMessage("Ha empezado un día de juego",
                who + " ha empezado un día de juego en " + league.getName() + ". Sigue las partidas en directo.",
                "/?group=" + league.getId(), "score-day-" + league.getId()));
    }
}
