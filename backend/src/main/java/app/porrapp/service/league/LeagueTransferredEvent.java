package app.porrapp.service.league;

/** Una liga ha cambiado de dueño; {@code userId} es quien la recibe. */
public record LeagueTransferredEvent(Long leagueId, Long userId) {
}
