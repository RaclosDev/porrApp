package app.porrapp.service.prediction;

/**
 * Un partido ya cerrado, con predicciones, vuelve a admitirlas porque se ha movido su fecha o quitado su resultado.
 *
 * @param userId quien lo ha hecho, que no recibe el aviso
 */
public record MatchReopenedEvent(Long leagueId, Long matchId, Long userId) {
}
