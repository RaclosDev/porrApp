package app.porrapp.dto;

import app.porrapp.model.Competition;
import app.porrapp.model.TournamentFormat;

/**
 * Rondas eliminatorias que juega un torneo con fase de grupos: lo justo para nombrar las de una liga
 * (clasificación, gráfica y reglas de puntos) sin pedir la forma entera de su cuadro.
 *
 * @param firstRound      ronda en la que empieza el cuadro, con el nombre con el que se guarda:
 *                        "r32", "r16", "qf" o "sf"; "final" si un cuadro propio solo tiene la final
 * @param thirdPlaceMatch se juega el partido por el tercer puesto
 */
public record TournamentRoundsDTO(String firstRound, boolean thirdPlaceMatch) {

    /** Rondas del torneo de la competición, o {@code null} si no es un torneo con grupos. */
    public static TournamentRoundsDTO of(Competition competition) {
        TournamentFormat format = competition == null ? null : competition.tournamentFormat();
        return format == null ? null
                : new TournamentRoundsDTO(TournamentFormatDTO.key(format.firstRound()), format.thirdPlaceMatch());
    }

    /** Un cuadro propio de esas rondas, contadas desde la final: sin partido por el tercer puesto. */
    static TournamentRoundsDTO ofBracket(int rounds) {
        return new TournamentRoundsDTO(switch (rounds) {
            case 1 -> "final";
            case 2 -> "sf";
            case 3 -> "qf";
            case 4 -> "r16";
            default -> "r32";
        }, false);
    }
}
