package app.porrapp.service.prediction;

/**
 * Un partido ya cerrado, con predicciones, vuelve a admitirlas porque se ha movido su fecha.
 *
 * @param userId quien la ha movido, que no recibe el aviso
 */
public record MatchReopenedEvent(Long leagueId, Long matchId, Long userId) {
}
