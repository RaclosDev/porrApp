package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.util.JoinCodeGenerator;
import app.porrapp.util.TextSanitizer;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.Optional;

/**
 * Lo que comparte crear una liga de cualquier clase (porra, juegos de mesa, póker o torneo): reconocer la
 * creación repetida por su clave, reservar un código de invitación libre, guardar la liga y dar de alta a quien
 * la crea como administrador. Los topes por dueño, las validaciones y lo que cada clase añade después (edición,
 * jugadores, torneo) siguen en su servicio. Corre dentro de la transacción de quien la llama.
 */
@Component
@RequiredArgsConstructor
public class LeagueFactory {

    /** Las ligas de juegos de mesa nacieron con códigos de 8 caracteres; el resto usa los 10 habituales. */
    static final int SCOREBOARD_CODE_LENGTH = 8;

    private final LeagueRepository leagues;
    private final MembershipRepository memberships;

    /**
     * La liga que este usuario ya creó con esa clave de idempotencia, sea de la clase que sea. Sin clave (una
     * aplicación anterior a la idempotencia) no hay repetición que reconocer.
     */
    public Optional<League> alreadyCreated(UserAccount owner, String creationKey) {
        if (creationKey == null) return Optional.empty();
        return leagues.findByAdminUserIdAndCreationKey(owner.getId(), creationKey);
    }

    /**
     * Como {@link #alreadyCreated(UserAccount, String)}; si se perdió la respuesta y se ha repetido con otro nombre,
     * la liga se queda con el nuevo.
     */
    public Optional<League> repeated(UserAccount owner, String creationKey, String name) {
        Optional<League> existing = alreadyCreated(owner, creationKey);
        existing.filter(league -> name != null && !TextSanitizer.isInvisible(name) && !name.strip().equals(league.getName()))
                .ifPresent(league -> {
                    league.setName(name.strip());
                    leagues.save(league);
                });
        return existing;
    }

    /** Como {@link #repeated(UserAccount, String, String)}, pero una clave gastada en otra clase de liga es un conflicto. */
    public Optional<League> repeated(UserAccount owner, String creationKey, String name, String kind) {
        Optional<League> existing = alreadyCreated(owner, creationKey);
        if (existing.isPresent() && !kind.equals(existing.get().getKind())) {
            throw BusinessException.conflict("La solicitud ya se ha usado");
        }
        return repeated(owner, creationKey, name);
    }

    /** Guarda la liga con un código de invitación nuevo y a su creador como miembro administrador. */
    public League create(UserAccount owner, String name, String kind, String creationKey) {
        if (TextSanitizer.isInvisible(name)) throw BusinessException.badRequest("El nombre no puede estar vacío");
        League league = leagues.save(League.builder().name(name).joinCode(newJoinCode(kind)).adminUser(owner)
                .kind(kind).creationKey(creationKey).build());
        memberships.save(Membership.builder().id(new Membership.MembershipId(owner.getId(), league.getId()))
                .user(owner).league(league).role("ADMIN").build());
        return league;
    }

    private String newJoinCode(String kind) {
        if (League.KIND_SCOREBOARD.equals(kind)) {
            return JoinCodeGenerator.unique(SCOREBOARD_CODE_LENGTH, this::taken,
                    "No se pudo generar el código, inténtalo de nuevo");
        }
        return JoinCodeGenerator.unique(this::taken);
    }

    private boolean taken(String code) {
        return leagues.findByJoinCode(code).isPresent();
    }
}
