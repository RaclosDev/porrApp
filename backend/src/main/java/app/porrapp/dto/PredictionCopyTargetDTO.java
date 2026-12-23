package app.porrapp.dto;

/**
 * Otra liga del usuario en la que caben sus predicciones de la jornada.
 *
 * @param count cuántas se copiarían: solo partidos abiertos y aún sin predicción
 */
public record PredictionCopyTargetDTO(Long leagueId, String leagueName, int count) {
}
