package app.porrapp.service.league;

import app.porrapp.service.notification.PushMessage;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.UserAccountRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Envía por push los avisos comunes a cualquier liga (alguien se une, temporada nueva, nombramiento de
 * administrador, cesión) fuera de la petición y después de confirmar el cambio. Los propios de póker salen de
 * {@link PokerAlertsNotifier} y los de juegos de mesa de {@link BoardGameAlertsNotifier}.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class MemberJoinedNotifier {

    private final LeagueRepository leagueRepository;
    private final UserAccountRepository userAccountRepository;
    private final MembershipRepository membershipRepository;
    private final LeaguePushDelivery delivery;

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onAdminGranted(LeagueAdminGrantedEvent event) {
        notifyNewAdmin(event.leagueId(), event.userId(), "Permisos de administrador", "Ahora puedes administrar «%s».",
                "league-admin-granted-");
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onLeagueTransferred(LeagueTransferredEvent event) {
        notifyNewAdmin(event.leagueId(), event.userId(), "Te han cedido una liga", "«%s» ahora es tuya: la administras tú.",
                "league-transferred-");
    }

    private void notifyNewAdmin(Long leagueId, Long userId, String title, String body, String tag) {
        try {
            if (!delivery.isEnabled()) return;
            Membership target = membershipRepository.findById(new Membership.MembershipId(userId, leagueId))
                    .orElse(null);
            if (target == null || !"ADMIN".equals(target.getRole())) return;
            UserAccount user = target.getUser();
            if (!user.isMatchRemindersEnabled() && !user.isMemberJoinedAlertsEnabled()
                    && !user.isMatchdayFinishedAlertsEnabled() && !user.isPokerAlertsEnabled()
                    && !user.isBoardGameAlertsEnabled()) return;

            League league = target.getLeague();
            String url = league.isTournament() ? "/torneos/" + league.getId() : "/?group=" + league.getId();
            delivery.deliver(Set.of(userId), new PushMessage(title, body.formatted(league.getName()), url,
                    tag + league.getId()));
        } catch (RuntimeException e) {
            log.error("No se pudo avisar al nuevo administrador de la liga {}: {}", leagueId, e.getMessage(), e);
        }
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onMemberJoined(MemberJoinedLeagueEvent event) {
        try {
            int sent = notifyMembers(event);
            if (sent > 0) log.info("Aviso de nuevo miembro de la liga {} enviado a {} usuarios", event.leagueId(), sent);
        } catch (RuntimeException e) {
            log.error("No se pudo avisar del nuevo miembro de la liga {}: {}", event.leagueId(), e.getMessage(), e);
        }
    }

    /** @return usuarios a los que ha llegado el aviso en al menos un dispositivo */
    int notifyMembers(MemberJoinedLeagueEvent event) {
        if (!delivery.isEnabled()) return 0;
        League league = leagueRepository.findById(event.leagueId()).orElse(null);
        // En una liga pública entra cualquiera: avisar de cada alta sería ruido.
        if (league == null || league.isPublicLeague()) return 0;
        UserAccount joined = userAccountRepository.findById(event.userId()).orElse(null);
        if (joined == null) return 0;

        List<Membership> memberships = membershipRepository.findByLeagueId(league.getId());
        Set<Long> recipients = memberships.stream()
                .map(Membership::getUser)
                .filter(user -> user != null && !user.getId().equals(joined.getId()) && user.isMemberJoinedAlertsEnabled())
                .map(UserAccount::getId)
                .collect(Collectors.toSet());
        if (recipients.isEmpty()) return 0;

        return delivery.deliver(recipients, message(league, joined, memberships.size()));
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onLeagueRepeated(LeagueRepeatedEvent event) {
        try {
            int sent = notifyRepeated(event);
            if (sent > 0) log.info("Aviso de la liga repetida {} enviado a {} usuarios", event.leagueId(), sent);
        } catch (RuntimeException e) {
            log.error("No se pudo avisar de la liga repetida {}: {}", event.leagueId(), e.getMessage(), e);
        }
    }

    /**
     * Avisa a quienes han entrado en la liga de la temporada nueva sin pedirlo: su administrador la ha
     * repetido y ya la tienen entre sus ligas.
     *
     * @return usuarios a los que ha llegado el aviso en al menos un dispositivo
     */
    int notifyRepeated(LeagueRepeatedEvent event) {
        if (!delivery.isEnabled()) return 0;
        League league = leagueRepository.findById(event.leagueId()).orElse(null);
        if (league == null) return 0;
        Set<Long> recipients = membershipRepository.findByLeagueId(league.getId()).stream()
                .map(Membership::getUser)
                .filter(user -> user != null && !user.getId().equals(event.userId())
                        && user.isMemberJoinedAlertsEnabled())
                .map(UserAccount::getId)
                .collect(Collectors.toSet());
        if (recipients.isEmpty()) return 0;

        String season = event.season() == null || event.season().isBlank() ? "nueva" : event.season().trim();
        return delivery.deliver(recipients, new PushMessage("Nueva temporada de tu liga",
                league.getName() + " sigue en la temporada " + season + ". Ya puedes hacer tus predicciones.",
                "/?group=" + league.getId(), "league-repeated-" + league.getId()));
    }

    private PushMessage message(League league, UserAccount joined, int memberCount) {
        String name = joined.getParticipantName() == null || joined.getParticipantName().isBlank()
                ? "Un nuevo participante" : joined.getParticipantName().trim();
        // El título se corta en una línea en la pantalla de bloqueo: quién y a qué liga van en el cuerpo,
        // que se ve entero. Lleva al inicio de esa liga (el inicio cambia a la liga de ?group=).
        return new PushMessage("Nuevo miembro en tu liga",
                name + " se ha unido a " + league.getName() + ". Ya sois " + memberCount + ".",
                "/?group=" + league.getId(), "member-joined-" + league.getId());
    }
}
