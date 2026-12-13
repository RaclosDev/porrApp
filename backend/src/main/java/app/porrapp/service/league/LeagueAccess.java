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
        if (!memberships.existsById(new Membership.MembershipId(userId, leagueId))) {
            throw BusinessException.notFound(notFound);
        }
        return (lock ? leagues.findWithLockById(leagueId) : leagues.findById(leagueId))
                .filter(league -> kind.equals(league.getKind()))
                .orElseThrow(() -> BusinessException.notFound(notFound));
    }
}
