package app.porrapp.service.league;

import app.porrapp.model.League;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.service.notification.WebSocketService;
import app.porrapp.util.AfterCommit;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.HashSet;
import java.util.Set;

/** Avisa en directo a los miembros de una liga de póker de que algo suyo ha cambiado. */
@Component
@RequiredArgsConstructor
public class PokerLive {
    private final MembershipRepository memberships;
    private final WebSocketService webSocket;

    /** El aviso sale cuando los datos ya están guardados: si no, los móviles recargarían lo de antes. */
    public void changed(League league) {
        Long leagueId = league.getId();
        Set<Long> audience = new HashSet<>(memberships.findUserIdsByLeagueId(leagueId));
        if (league.getAdminUserId() != null) audience.add(league.getAdminUserId());
        AfterCommit.run(() -> webSocket.notifyPokerChanged(leagueId, audience));
    }
}
