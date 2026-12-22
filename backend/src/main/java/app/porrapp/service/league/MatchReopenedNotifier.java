package app.porrapp.service.league;

import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.Membership;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.service.notification.PushMessage;
import app.porrapp.service.prediction.MatchReopenedEvent;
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

/** Avisa a los miembros de que un partido ya cerrado de su competición se ha movido y vuelve a admitir predicciones. */
@Slf4j
@Component
@RequiredArgsConstructor
public class MatchReopenedNotifier {

    private final LeagueRepository leagues;
    private final MatchRepository matches;
    private final MembershipRepository memberships;
    private final LeaguePushDelivery delivery;

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onMatchReopened(MatchReopenedEvent event) {
        try {
            notifyMembers(event);
        } catch (RuntimeException e) {
            log.error("No se pudo avisar del partido reabierto {} de la liga {}: {}", event.matchId(), event.leagueId(),
                    e.getMessage(), e);
        }
    }

    /** @return usuarios a los que ha llegado el aviso en al menos un dispositivo */
    int notifyMembers(MatchReopenedEvent event) {
        if (!delivery.isEnabled()) return 0;
        League league = leagues.findById(event.leagueId()).orElse(null);
        Match match = matches.findById(event.matchId()).orElse(null);
        if (league == null || match == null) return 0;
        Set<Long> recipients = memberships.findByLeagueId(league.getId()).stream().map(Membership::getUser)
                .filter(user -> user != null && !user.getId().equals(event.userId()) && user.isMatchRemindersEnabled())
                .map(UserAccount::getId).collect(Collectors.toSet());
        if (recipients.isEmpty()) return 0;
        return delivery.deliver(recipients, new PushMessage("Un partido se ha vuelto a abrir",
                name(match.getHomeTeam()) + " - " + name(match.getAwayTeam()) + " cambia de fecha en " + league.getName()
                        + ". Puedes cambiar tu predicción.",
                "/?group=" + league.getId(), "match-reopened-" + match.getId()));
    }

    private static String name(Team team) {
        return team == null ? Team.PLACEHOLDER_NAME : team.getName();
    }
}
