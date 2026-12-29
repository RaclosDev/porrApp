package app.porrapp.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import tools.jackson.databind.annotation.JsonSerialize;

import java.time.Instant;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MatchdayFixturePredictionDTO {

    private Long matchId;
    private String homeTeam;
    private String awayTeam;
    private Long homeTeamId;
    private Long awayTeamId;
    private String homeTeamLogo;
    private String awayTeamLogo;
    @JsonSerialize(using = MadridDateTimeSerializer.class)
    private Instant matchDate;
    private String round;
    /**
     * Jornada en curso: el partido es de otra jornada que se juega con ella (un aplazado de una anterior o
     * un adelantado de una posterior). Null en el resto.
     */
    private Boolean otherRound;
    private String groupName;
    /** Competición del partido, solo en las ligas que juntan varias. */
    private String competitionName;
    /** Deporte del partido ({@code Sport}): en los que no admiten empate no se ofrece la X. */
    private String sport;
    private Boolean finished;
    private String status;
    private Integer actualHomeScore;
    private Integer actualAwayScore;
    private String displayClock;
    /**
     * Tenis: sets que hay que ganar (2 o 3). LoL: partidas que hay que ganar en una serie al mejor de tres
     * o de cinco (2 o 3), para predecir su resultado. Null en el resto.
     */
    private Integer setsToWin;
    /** LoL: la serie es al mejor de 1, 3 o 5 partidas; null si no se sabe o no es LoL. */
    private Integer bestOf;
    /** Tenis: quién ha ganado ("1" o "2"), también tras una retirada o un W.O., que no tienen marcador. */
    private String winnerSign;

    /** Se puede predecir el marcador, además del signo: solo fútbol, si la liga lo tiene encendido. */
    private boolean scorePick;

    // Pronóstico del usuario
    private Integer predHomeScore;
    private Integer predAwayScore;
    private String predSign;
    /** Pelea de la UFC: método y asalto elegidos. */
    private String predMethod;
    private Integer predRound;
    /** Cuándo se eligió, en milisegundos. */
    private Long predChosenAt;

    /** Datos de pelea si el partido es de la UFC; null en el resto. */
    private FightInfoDTO fight;

    // Estado del partido y cierre
    private boolean locked;
    private String lockReason;
    /** Cerrado solo para quien pregunta: movió su fecha o quitó su resultado con las predicciones ya cerradas. */
    private boolean ownMove;
    /** Aún falta un rival («Por definir»): cerrado hasta que se conozcan los dos. */
    private boolean awaitingTeams;
    /** Cuándo deja de poder cambiarse el pronóstico (puede ser antes del partido). */
    @JsonSerialize(using = MadridDateTimeSerializer.class)
    private Instant lockAt;

    // Puntuación calculada si el partido ha finalizado
    private Integer pointsAwarded;
    private Boolean isExactScore;
    private Boolean isCorrectSign;
    private String scoringDetails;
}
