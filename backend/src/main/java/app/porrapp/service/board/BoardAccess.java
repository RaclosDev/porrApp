package app.porrapp.service.board;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.UserAccount;
import app.porrapp.service.league.LeagueAdmins;
import app.porrapp.service.league.LeagueAccess;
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
    private final LeagueAccess access;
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
        return access.member(userId, leagueId, League.KIND_SCOREBOARD, false, "Liga no encontrada");
    }

    /** Como {@link #visible}, con la fila de la liga bloqueada hasta el final de la transacción. */
    League visibleLocked(Long userId, Long leagueId) {
        return access.member(userId, leagueId, League.KIND_SCOREBOARD, true, "Liga no encontrada");
    }

    public League administered(Long userId, Long leagueId) {
        return LeagueAdmins.require(visible(userId, leagueId), userId, "Solo el administrador de la liga puede hacerlo");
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
