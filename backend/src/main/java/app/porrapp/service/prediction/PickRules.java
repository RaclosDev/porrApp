package app.porrapp.service.prediction;

import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Fight;
import app.porrapp.model.FightMethod;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.Sport;
import app.porrapp.scoring.LolSeriesScoring;
import app.porrapp.scoring.TennisScoring;

import java.util.Set;

/** Qué se puede pronosticar en un partido según su deporte, y cómo queda guardado. */
final class PickRules {

    private PickRules() {
    }

    /**
     * Signo del pronóstico (1, X o 2): el del marcador si se da entero o, si no, el elegido. Rechaza lo que no
     * puede pasar en el deporte del partido.
     */
    static String sign(Match match, MatchPredictionItemDTO item, boolean survivor) {
        String sign = item.getSign();
        if ((item.getHomeScore() == null) != (item.getAwayScore() == null)) {
            throw BusinessException.badRequest("Completa los dos marcadores del partido.");
        }
        if (item.getHomeScore() != null && item.getAwayScore() != null) {
            int cmp = Integer.compare(item.getHomeScore(), item.getAwayScore());
            sign = cmp > 0 ? "1" : (cmp == 0 ? "X" : "2");
        }
        if (!Set.of("1", "X", "2").contains(sign == null ? "" : sign)) {
            throw BusinessException.badRequest("La predicción debe incluir un marcador completo o un signo 1, X o 2.");
        }
        if (TennisScoring.applies(match)) checkTennisPick(match, item, sign);
        if (LolSeriesScoring.applies(match) && !survivor) checkSeriesPick(match, item);
        if ("X".equals(sign) && !Sport.allowsDraws(match)) {
            throw BusinessException.badRequest("En este deporte se predice quién gana: no hay empate.");
        }
        return sign;
    }

    /** Marcador (si se dio) y signo, aún sin puntos: un 0-0 del proveedor antes de empezar no es un resultado. */
    static void applyResult(MatchPrediction prediction, MatchPredictionItemDTO item, String sign) {
        prediction.setHomeScore(item.getHomeScore());
        prediction.setAwayScore(item.getAwayScore());
        prediction.setPredictionSign(sign);
        clearPoints(prediction);
    }

    /**
     * Predicción de una pelea: el ganador ("1" esquina roja, "2" azul) y, si se quiere, el método y el asalto.
     * El asalto solo vale con un KO/TKO o una sumisión y dentro de los asaltos previstos.
     */
    static void applyFight(MatchPrediction prediction, MatchPredictionItemDTO item, Fight fight) {
        String sign = item.getSign() == null ? "" : item.getSign().trim();
        if (!Set.of("1", "2").contains(sign) || item.getHomeScore() != null || item.getAwayScore() != null) {
            throw BusinessException.badRequest("En una pelea se elige quién gana: 1 o 2, sin marcador.");
        }
        FightMethod method = null;
        if (item.getMethod() != null && !item.getMethod().isBlank()) {
            method = FightMethod.predicted(item.getMethod());
            if (method == null) {
                throw BusinessException.badRequest("El método tiene que ser KO/TKO, sumisión o decisión.");
            }
        }
        Integer round = item.getRound();
        if (round != null) {
            int scheduled = fight != null && fight.getScheduledRounds() != null ? fight.getScheduledRounds() : 5;
            if (method == null || !method.finish()) {
                throw BusinessException.badRequest("El asalto solo se elige con un KO/TKO o una sumisión.");
            }
            if (round < 1 || round > scheduled) {
                throw BusinessException.badRequest(String.format("Esta pelea es a %d asaltos.", scheduled));
            }
        }
        prediction.setHomeScore(null);
        prediction.setAwayScore(null);
        prediction.setPredictionSign(sign);
        prediction.setPredictedMethod(method != null ? method.name() : null);
        prediction.setPredictedRound(round);
        clearPoints(prediction);
    }

    /** Deja el pronóstico sin puntuar. */
    static void clearPoints(MatchPrediction prediction) {
        prediction.setPointsAwarded(null);
        prediction.setIsExactScore(null);
        prediction.setIsCorrectSign(null);
        prediction.setScoringDetails(null);
    }

    /** Tenis: no hay empate y, si se dan los sets, tienen que ser un resultado posible (2-1, 3-0…). */
    private static void checkTennisPick(Match match, MatchPredictionItemDTO item, String sign) {
        if ("X".equals(sign)) {
            throw BusinessException.badRequest("En tenis no hay empate: elige quién gana.");
        }
        if (item.getHomeScore() != null && item.getAwayScore() != null && !TennisScoring.validSets(
                item.getHomeScore(), item.getAwayScore(), TennisScoring.setsToWin(match.getCompetition()))) {
            throw BusinessException.badRequest("Ese resultado en sets no es posible en este partido.");
        }
    }

    /**
     * LoL: el resultado de la serie, si se da, tiene que ser posible al mejor de su número de partidas
     * (2-0 o 2-1 al mejor de tres). Al mejor de uno solo se elige quién gana.
     */
    private static void checkSeriesPick(Match match, MatchPredictionItemDTO item) {
        if (item.getHomeScore() == null || item.getAwayScore() == null) return;
        Integer gamesToWin = LolSeriesScoring.gamesToWin(match);
        if (gamesToWin == null) {
            throw BusinessException.badRequest("En esta serie solo se elige quién gana.");
        }
        if (!TennisScoring.validSets(item.getHomeScore(), item.getAwayScore(), gamesToWin)) {
            throw BusinessException.badRequest("Ese resultado no es posible en una serie al mejor de "
                    + match.getBestOf() + ".");
        }
    }
}
