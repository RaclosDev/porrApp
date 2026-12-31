package app.porrapp.service.league;

import java.util.Set;

/**
 * Una noche de juegos lleva horas sin que nadie apunte nada y sigue abierta.
 *
 * @param leagueId liga en la que se juega
 * @param userIds  cuentas de quienes han jugado esa noche
 */
public record BoardNightIdleEvent(Long leagueId, Set<Long> userIds) {
}
