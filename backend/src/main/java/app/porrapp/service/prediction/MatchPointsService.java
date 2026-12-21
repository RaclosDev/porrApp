package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Fight;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Sport;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.FightRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.scoring.MatchScoreResult;
import app.porrapp.scoring.MatchScoringCalculator;
import app.porrapp.scoring.ScoringRuleSet;
import lombok.RequiredArgsConstructor;
import org.hibernate.Hibernate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/** Puntúa los pronósticos por partido cuando cambia un resultado o las reglas de una liga. */
@Service
@RequiredArgsConstructor
public class MatchPointsService {

    private final MatchRepository matchRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final PredictionRepository predictionRepository;
    private final EditionRepository editionRepository;
    private final MatchScoringCalculator matchScoringCalculator;
    private final ScoreInvalidationService scoreInvalidationService;
    private final FightRepository fightRepository;

    /** Si algún pronóstico del partido sigue sin puntuar. */
    @Transactional(readOnly = true)
    public boolean hasUnscoredPredictions(Long matchId) {
        return matchId != null && matchPredictionRepository.existsByMatchIdAndPointsAwardedIsNull(matchId);
    }

    /** Evalúa o actualiza los puntos provisionales mientras cambia el marcador en directo. */
    @Transactional
    public void evaluatePredictionsForMatch(Match match) {
        if (match == null || !PickScoring.isUnderway(match) || match.getId() == null) return;
        match = withCompetition(match);
        invalidateSurvivorEditions(match);
        // En tenis solo puntúa el partido terminado; una retirada o un W.O. tienen ganador sin marcador.
        if (!PickScoring.hasResult(match)) return;

        List<MatchPrediction> predictions = matchPredictionRepository.findByMatchId(match.getId());
        // El partido puede llegar sin sesión (sincronización): se mira por su id si es una pelea.
        Fight fight = predictions.isEmpty() ? null : fightRepository.findById(match.getId()).orElse(null);
        Set<Prediction> affectedPredictions = new HashSet<>();
        for (MatchPrediction mp : predictions) {
            ScoringRuleSet rules = ScoringRuleSet.forEdition(mp.getPrediction() != null ? mp.getPrediction().getEdition() : null);
            MatchScoreResult result = PickScoring.score(matchScoringCalculator, mp, match, fight, rules);
            if (result == null) continue;
            applyScore(mp, result);
            matchPredictionRepository.save(mp);

            if (mp.getPrediction() != null) {
                affectedPredictions.add(mp.getPrediction());
            }
        }

        recalculate(affectedPredictions);
    }

    /**
     * Quita los puntos de un partido que deja de tener resultado (suspendido, aplazado, cancelado o devuelto a
     * sin jugar): sus pronósticos vuelven a estar sin puntuar y las porras se recalculan sin ellos.
     */
    @Transactional
    public void clearMatchPoints(Match match) {
        if (match == null || match.getId() == null) return;
        match = withCompetition(match);
        invalidateSurvivorEditions(match);
        Set<Prediction> affectedPredictions = new HashSet<>();
        List<MatchPrediction> cleared = new ArrayList<>();
        for (MatchPrediction mp : matchPredictionRepository.findByMatchId(match.getId())) {
            if (mp.getPointsAwarded() == null && mp.getIsExactScore() == null && mp.getIsCorrectSign() == null
                    && mp.getScoringDetails() == null) continue;
            PickRules.clearPoints(mp);
            cleared.add(mp);
            if (mp.getPrediction() != null) affectedPredictions.add(mp.getPrediction());
        }
        if (cleared.isEmpty()) return;
        matchPredictionRepository.saveAll(cleared);
        recalculate(affectedPredictions);
    }

    /** La sincronización guarda el partido fuera de esta sesión: su competición (perezosa) no se podría leer. */
    private Match withCompetition(Match match) {
        return match.getCompetition() == null || Hibernate.isInitialized(match.getCompetition())
                ? match : matchRepository.findById(match.getId()).orElse(match);
    }

    /** Las porras con pronósticos en el partido se vuelven a sumar, y sus clasificaciones dejan la caché. */
    private void recalculate(Set<Prediction> predictions) {
        evictLeaderboardsOf(predictions);
        for (Prediction prediction : predictions) {
            prediction.setScoreCalculatedAt(null);
            predictionRepository.save(prediction);
        }
    }

    /** Solo las clasificaciones de las ligas con pronósticos en el partido; las demás no cambian. */
    private void evictLeaderboardsOf(Set<Prediction> predictions) {
        predictions.stream()
                .map(Prediction::getEdition)
                .filter(Objects::nonNull)
                .map(Edition::getLeague)
                .filter(Objects::nonNull)
                .map(League::getId)
                .filter(Objects::nonNull)
                .distinct()
                .forEach(scoreInvalidationService::evictLeaderboardAfterCommit);
    }

    /**
     * Superviviente: al empezar o terminar un partido también puede caer quien no eligió en su
     * jornada, que no tiene pronóstico en este partido; se recalcula toda la edición.
     */
    private void invalidateSurvivorEditions(Match match) {
        if (match.getCompetition() == null) return;
        for (Edition edition : editionRepository.findActiveByPoolFormat(PoolFormat.SURVIVOR)) {
            if (edition.getCompetition() != null
                    && Objects.equals(edition.getCompetition().getId(), match.getCompetition().getId())) {
                scoreInvalidationService.invalidateEdition(edition.getId());
            }
        }
    }

    /**
     * Vuelve a puntuar los pronósticos de los partidos ya terminados de una edición con sus reglas actuales.
     * Se usa al cambiar la puntuación de la liga; los partidos por jugar siguen sin puntos.
     *
     * @return número de pronósticos puntuados de nuevo
     */
    @Transactional
    public int rescoreEdition(Edition edition) {
        if (edition == null || edition.getId() == null) return 0;
        ScoringRuleSet rules = ScoringRuleSet.forEdition(edition);
        List<MatchPrediction> rescored = new ArrayList<>();
        List<MatchPrediction> all = matchPredictionRepository.findWithMatchByPredictionEditionId(edition.getId());
        Map<Long, Fight> fights = Sport.isMma(edition.getCompetition())
                ? fightsOf(fightRepository, all.stream().map(MatchPrediction::getMatch).filter(Objects::nonNull).toList()) : Map.of();
        for (MatchPrediction mp : all) {
            Match match = mp.getMatch();
            if (match == null || !Boolean.TRUE.equals(match.getFinished())
                    || !PickScoring.hasResult(match)) {
                continue;
            }
            MatchScoreResult result = PickScoring.score(matchScoringCalculator, mp, match, fights.get(match.getId()), rules);
            if (result == null) continue;
            applyScore(mp, result);
            rescored.add(mp);
        }
        matchPredictionRepository.saveAll(rescored);
        return rescored.size();
    }

    private static void applyScore(MatchPrediction mp, MatchScoreResult result) {
        mp.setPointsAwarded(result.totalPoints());
        mp.setIsExactScore(result.exactScore());
        mp.setIsCorrectSign(result.correctSign());
        mp.setScoringDetails(result.explanation());
    }

    /** Datos de pelea de los partidos de la UFC de la lista, por id de partido. */
    static Map<Long, Fight> fightsOf(FightRepository fightRepository, List<Match> matches) {
        List<Long> ids = matches.stream()
                .filter(m -> m.getId() != null && Sport.isMma(m.getCompetition()))
                .map(Match::getId)
                .toList();
        if (ids.isEmpty()) return Map.of();
        return fightRepository.findByMatchIdIn(ids).stream().collect(Collectors.toMap(Fight::getMatchId, f -> f));
    }
}
