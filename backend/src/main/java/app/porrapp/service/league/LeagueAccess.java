package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * Entrada común a una liga de una clase concreta (juegos, póker): solo pasa quien es miembro. Que la
 * liga no exista, sea de otra clase o no sea suya responde lo mismo, para no revelar cuáles existen.
 */
@Component
@RequiredArgsConstructor
public class LeagueAccess {

    private final LeagueRepository leagues;
    private final MembershipRepository memberships;

    /**
     * La liga de la clase {@code kind} si {@code userId} es miembro.
     *
     * @param lock     bloquea su fila hasta el final de la transacción: quien llega después, espera
     * @param notFound lo que se responde (404) en cualquier otro caso
     */
    public League member(Long userId, Long leagueId, String kind, boolean lock, String notFound) {
        var membership = new Membership.MembershipId(userId, leagueId);
        // Quien no es de la liga ni la lee ni la bloquea.
        if (!memberships.existsById(membership)) throw BusinessException.notFound(notFound);
        return (lock ? leagues.findWithLockById(leagueId) : leagues.findById(leagueId))
                .filter(league -> kind.equals(league.getKind()))
                // Se repite tras esperar el bloqueo: a quien acaban de expulsar no le vale lo que tenía a medias.
                .filter(league -> !lock || memberships.existsById(membership))
                .orElseThrow(() -> BusinessException.notFound(notFound));
    }
}
