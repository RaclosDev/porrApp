package app.porrapp.service.board;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.WebSocketService;
import app.porrapp.util.AfterCommit;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.HashSet;
import java.util.Set;

/** Quién puede ver y cambiar una liga de juegos, qué día de juego es hoy y a quién avisar de los cambios. */
@Component
@RequiredArgsConstructor
public class BoardAccess {

    static final ZoneId MADRID = ZoneId.of("Europe/Madrid");
    /** Hasta las 6:00 sigue siendo la quedada de la noche anterior. */
    static final int NIGHT_CUTOFF_HOUR = 6;

    private final UserAccountRepository users;
    private final LeagueRepository leagues;
    private final MembershipRepository memberships;
    private final WebSocketService webSocket;
    private Clock clock = Clock.systemUTC();

    void useClock(Clock testClock) {
        this.clock = testClock;
    }

    public UserAccount account(String email) {
        return users.findByGoogleEmail(email).orElseThrow(() -> BusinessException.forbidden("Usuario no encontrado"));
    }

    public Long userId(String email) {
        return account(email).getId();
    }

    /** La liga si el usuario es miembro; si no existe o no es suya, el mismo error (no se filtra su existencia). */
    public League visible(Long userId, Long leagueId) {
        League league = leagues.findById(leagueId).filter(League::isScoreboard)
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        if (!memberships.existsById(new Membership.MembershipId(userId, leagueId))) {
            throw BusinessException.notFound("Liga no encontrada");
        }
        return league;
    }

    public League administered(Long userId, Long leagueId) {
        League league = visible(userId, leagueId);
        if (!league.isAdmin(userId)) throw BusinessException.forbidden("Solo el administrador de la liga puede hacerlo");
        return league;
    }

    /** El día de juego de ahora: hasta las 6:00 cuenta como la noche anterior. */
    public LocalDate today() {
        return ZonedDateTime.now(clock).withZoneSameInstant(MADRID).minusHours(NIGHT_CUTOFF_HOUR).toLocalDate();
    }

    public LocalDate dayOf(java.time.Instant instant) {
        return instant.atZone(MADRID).minusHours(NIGHT_CUTOFF_HOUR).toLocalDate();
    }

    public java.time.Instant now() {
        return clock.instant();
    }

    public Set<Long> audience(League league) {
        Set<Long> audience = new HashSet<>(memberships.findUserIdsByLeagueId(league.getId()));
        if (league.getAdminUserId() != null) audience.add(league.getAdminUserId());
        return audience;
    }

    /** El aviso sale cuando los datos ya están guardados: si no, los móviles recargarían lo de antes. */
    public void changed(League league) {
        Set<Long> audience = audience(league);
        Long leagueId = league.getId();
        AfterCommit.run(() -> webSocket.notifyTrackerChanged(leagueId, audience));
    }

    static String clean(String value) {
        return value == null ? "" : value.trim().replaceAll("\\s+", " ");
    }
}
