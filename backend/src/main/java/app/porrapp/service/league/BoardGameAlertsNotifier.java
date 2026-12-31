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

    /** Pasado este tiempo la noche ya se ha cerrado sola y preguntar no sirve. */
    static final int IDLE_TTL_SECONDS = 6 * 60 * 60;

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

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onNightIdle(BoardNightIdleEvent event) {
        try {
            int sent = notifyNightIdle(event);
            if (sent > 0) log.info("Pregunta de si siguen jugando en la liga {} enviada a {} usuarios", event.leagueId(), sent);
        } catch (RuntimeException e) {
            log.error("No se pudo preguntar si siguen jugando en la liga {}: {}", event.leagueId(), e.getMessage(), e);
        }
    }

    /**
     * Pregunta a quienes han jugado esa noche, y siguen en la liga, si continúan o la terminan.
     *
     * @return usuarios a los que ha llegado el aviso en al menos un dispositivo
     */
    int notifyNightIdle(BoardNightIdleEvent event) {
        if (!delivery.isEnabled()) return 0;
        League league = leagueRepository.findById(event.leagueId()).orElse(null);
        if (league == null) return 0;
        Set<Long> recipients = membershipRepository.findByLeagueId(league.getId()).stream()
                .map(Membership::getUser)
                .filter(user -> user != null && event.userIds().contains(user.getId()) && user.isBoardGameAlertsEnabled())
                .map(UserAccount::getId)
                .collect(Collectors.toSet());
        if (recipients.isEmpty()) return 0;
        return delivery.deliver(recipients, new PushMessage("¿Seguís jugando?",
                "Nadie apunta nada en " + league.getName() + " desde hace 6 horas. Si ya habéis acabado, termina la noche.",
                "/?group=" + league.getId(), "score-day-" + league.getId()), IDLE_TTL_SECONDS);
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
