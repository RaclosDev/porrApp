package app.porrapp.dto;

import java.time.Instant;

/**
 * Un partido que no se juega con su jornada, para que el administrador se entere.
 *
 * @param kind          ADVANCED (adelantado: va antes que partidos por jugar de una jornada anterior),
 *                      LATE (aplazado con fecha nueva más de una semana después del resto de su jornada)
 *                      o POSTPONED (aplazado y aún sin fecha nueva)
 * @param round         la jornada del partido
 * @param playedInRound la jornada con la que se juega de hecho; null si no se sabe (aplazado sin fecha)
 */
public record AdminMisplacedMatchDTO(
        String kind,
        String competition,
        Long matchId,
        String match,
        String round,
        Instant matchDate,
        String playedInRound) {
}
