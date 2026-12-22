package app.porrapp.service.prediction;

import app.porrapp.model.Fight;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Sport;
import app.porrapp.scoring.FightScoring;
import app.porrapp.scoring.LolSeriesScoring;
import app.porrapp.scoring.MatchScoreResult;
import app.porrapp.scoring.MatchScoringCalculator;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.scoring.TennisScoring;

/** Puntos de un pronóstico con las reglas de su deporte y de su liga. */
final class PickScoring {

    private PickScoring() {
    }

    /** Puntos de una predicción; null si es una pelea que aún no ha acabado. */
    static MatchScoreResult score(MatchScoringCalculator calculator, MatchPrediction prediction, Match match,
                                  Fight fight, ScoringRuleSet rules) {
        if (fight != null) {
            return FightScoring.score(prediction.getPredictionSign(), prediction.getPredictedMethod(),
                    prediction.getPredictedRound(), match, fight, rules);
        }
        if (isSurvivor(prediction)) {
            return SurvivorRules.score(prediction.getPredictionSign(), match.getHomeScore(), match.getAwayScore(),
                    SurvivorRules.pickedTeam(prediction.getPredictionSign(), match),
                    SurvivorRules.Settings.of(prediction.getPrediction().getEdition()));
        }
        if (LolSeriesScoring.applies(match)) {
            return LolSeriesScoring.score(prediction.getPredictionSign(), prediction.getHomeScore(),
                    prediction.getAwayScore(), match, rules);
        }
        if (TennisScoring.applies(match)) {
            return TennisScoring.score(prediction.getPredictionSign(), prediction.getHomeScore(),
                    prediction.getAwayScore(), match, rules);
        }
        // Donde no hay empate (NBA, NFL) solo se predice quién gana: un marcador no da más puntos.
        boolean signOnly = prediction.getHomeScore() == null && prediction.getAwayScore() == null
                || prediction.getPredictionSign() != null && !Sport.allowsDraws(match);
        if (signOnly) {
            return calculator.calculateSign(prediction.getPredictionSign(), match.getHomeScore(),
                    match.getAwayScore(), rules);
        }
        return calculator.calculate(prediction.getHomeScore(), prediction.getAwayScore(),
                match.getHomeScore(), match.getAwayScore(), rules);
    }

    /**
     * Si el partido ya tiene un resultado con el que puntuar. El tenis y el LoL, solo al terminar y con
     * ganador: un set o una partida de ventaja no es una victoria.
     */
    static boolean hasResult(Match match) {
        if (TennisScoring.applies(match)) return TennisScoring.decided(match);
        if (LolSeriesScoring.applies(match)) return LolSeriesScoring.decided(match);
        return match.getHomeScore() != null && match.getAwayScore() != null;
    }

    /** El partido ha terminado o se está jugando. */
    static boolean isUnderway(Match match) {
        return Boolean.TRUE.equals(match.getFinished())
                || match.getStatus() == MatchStatusNormalized.LIVE
                || match.getStatus() == MatchStatusNormalized.PAUSED;
    }

    private static boolean isSurvivor(MatchPrediction prediction) {
        return prediction.getPrediction() != null && prediction.getPrediction().getEdition() != null
                && prediction.getPrediction().getEdition().getPoolFormat() == PoolFormat.SURVIVOR;
    }
}
