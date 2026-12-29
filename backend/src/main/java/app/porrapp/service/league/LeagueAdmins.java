package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.repository.LeagueRepository;

/**
 * Comprobación común de los cambios que solo puede hacer el administrador de una liga, en cualquiera
 * de sus clases. Cada llamada dice con qué texto se rechaza (403), porque el mensaje nombra lo que se
 * intentaba hacer; quién administra lo decide siempre {@link League#isAdmin}.
 */
public final class LeagueAdmins {

    static final String DEFAULT_FORBIDDEN = "No tienes permiso para administrar esta liga.";
    private static final String NOT_FOUND = "Liga no encontrada";

    private LeagueAdmins() {
    }

    /** La liga, si existe y la administra {@code email}; si no, falla. */
    public static League require(LeagueRepository leagues, Long leagueId, String email) {
        return require(leagues, leagueId, email, DEFAULT_FORBIDDEN);
    }

    /** La liga, si existe (si no, 404) y la administra {@code email} (si no, 403 con {@code forbidden}). */
    public static League require(LeagueRepository leagues, Long leagueId, String email, String forbidden) {
        League league = leagues.findById(leagueId)
                .orElseThrow(() -> BusinessException.notFound(NOT_FOUND));
        return require(league, email, forbidden);
    }

    /**
     * Como {@link #require(LeagueRepository, Long, String)}, con la fila de la liga bloqueada hasta el final de la
     * transacción. Va lo primero, antes de leer la liga de otra forma: si no, valdría lo que se leyó sin esperar.
     */
    static League requireLocked(LeagueRepository leagues, Long leagueId, String email) {
        League league = leagues.findWithLockById(leagueId).orElseThrow(() -> BusinessException.notFound(NOT_FOUND));
        return require(league, email, DEFAULT_FORBIDDEN);
    }

    /** Para quien ya tiene la liga cargada: pasa si la administra {@code email}; si no, 403. */
    public static League require(League league, String email, String forbidden) {
        if (league == null || !league.isAdmin(email)) {
            throw BusinessException.forbidden(forbidden);
        }
        return league;
    }

    /** Igual que {@link #require(League, String, String)}, para quien identifica al usuario por su id. */
    public static League require(League league, Long userId, String forbidden) {
        if (league == null || !league.isAdmin(userId)) {
            throw BusinessException.forbidden(forbidden);
        }
        return league;
    }
}
