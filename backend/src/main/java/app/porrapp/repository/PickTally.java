package app.porrapp.repository;

/**
 * Cuántos pronósticos de partido hay con esos mismos datos en un partido: lo que necesitan las estadísticas,
 * sin cargar un {@code MatchPrediction} (con su partido y los dos equipos) por cada uno.
 */
public record PickTally(Long matchId, Integer homeScore, Integer awayScore, String sign, String method, long count) {
}
