package app.porrapp.service.prediction;

import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.dto.TopScorerDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.ScorerPick;
import app.porrapp.model.SeasonFormat;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.SeasonStanding;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.ScorerPickRepository;
import app.porrapp.repository.SurvivorSpentLifeRepository;
import app.porrapp.scoring.CalculationContext;
import app.porrapp.scoring.ScorerChoice;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.scoring.ScoringStrategy;
import app.porrapp.scoring.TopScorerAward;
import app.porrapp.service.league.LeagueClosure;
import app.porrapp.service.tournament.OfficialResultsService;
import app.porrapp.service.tournament.TopScorerService;
import app.porrapp.util.TextSanitizer;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/** Puntos de una porra entera: cuadro, pichichi, zonas de temporada, superviviente y pronósticos por partido. */
@Component
@RequiredArgsConstructor
public class PredictionScorer {

    private final TopScorerService topScorerService;
    private final MatchRepository matchRepository;
    private final OfficialResultsService officialResultsService;
    /** Estrategia base: cada edición puntúa con ella y sus propias reglas ({@link ScoringStrategy#withRules}). */
    private final ScoringStrategy scoringStrategy;
    private final MembershipRepository membershipRepository;
    private final CustomBracketScoringService customBracketScoringService;
    private final ScorerPickRepository scorerPickRepository;
    private final LeagueClosure leagueClosure;
    private final SeasonStandingsService seasonStandingsService;
    private final SurvivorSpentLifeRepository spentLifeRepository;

    /** Empieza un cálculo; todas sus porras comparten lo que se lee de la base de datos. */
    Run start() {
        return new Run();
    }

    /**
     * Solo los cuadros del torneo con fase de grupos se puntúan contra su clasificación y su cuadro
     * oficiales; las ligas por jornadas, los cuadros propios y el resto de deportes no los necesitan.
     */
    private static boolean scoresAgainstOfficialBracket(Prediction pred) {
        Edition edition = pred.getEdition();
        return pred.getBracketData() != null && edition != null && edition.isGroupTournamentBracket()
                && !PredictableBracket.applies(edition);
    }

    private static void log(ParticipantScoreDTO score, String stage, int points, String message) {
        score.getLog().add(ParticipantScoreDTO.LogEntry.builder().stage(stage).amount(points).msg(message).build());
    }

    private static ParticipantScoreDTO emptyScore() {
        return ParticipantScoreDTO.builder()
                .r1(0).r32(0).r16(0).qf(0).sf(0).finals(0).scorer(0).matchPoints(0).standings(0).total(0)
                .log(new ArrayList<>())
                .exactMatches(new HashMap<>())
                .passedTeams(new HashMap<>())
                .build();
    }

    /**
     * Un cálculo: resultados y goleadores oficiales, tablas congeladas y calendarios, leídos una vez por
     * torneo y solo cuando alguna porra se puntúa contra ellos.
     */
    final class Run {
        private final Map<Long, OfficialResultsService.OfficialResults> official = new HashMap<>();
        private final Map<Long, List<TopScorerDTO>> scorers = new HashMap<>();
        private final Map<Long, List<SeasonStanding>> frozenTables = new HashMap<>();
        private final Map<Long, Map<Long, ScorerPick>> scorerPicks = new HashMap<>();
        private final Map<Long, Boolean> finished = new HashMap<>();
        private final Map<Long, Integer> scorerPoints = new HashMap<>();
        private final Map<String, ScoringStrategy> strategies = new HashMap<>();
        private final SurvivorStandings survivors = new SurvivorStandings(matchRepository, membershipRepository, spentLifeRepository);

        /** {@link SurvivorStandings#nextLock} */
        Instant nextSurvivorLock() {
            return survivors.nextLock();
        }

        /** Sin cuadro ni pronósticos no hay nada que puntuar, salvo que haya elegido el pichichi aparte. */
        boolean hasSomethingToScore(Prediction pred, List<MatchPrediction> picks) {
            return pred.getBracketData() != null || !picks.isEmpty() || hasStandaloneScorer(pred);
        }

        /** Puntos del cuadro (si lo tiene, con las reglas de su edición) más los de los pronósticos por partido. */
        ParticipantScoreDTO score(Prediction pred, List<MatchPrediction> picks) {
            Edition edition = pred.getEdition();
            ParticipantScoreDTO score = bracketScore(pred);
            addScorer(score, pred);
            addStandings(score, pred);
            if (edition != null && edition.getPoolFormat() == PoolFormat.SURVIVOR) addSurvivor(score, pred, picks);
            else addMatches(score, picks);
            score.setId(pred.getId());
            score.setUserId(pred.getUser() != null ? pred.getUser().getId() : null);
            score.setName(TextSanitizer.fixParticipantName(pred.getParticipantName()));
            score.setPredictionName(pred.getPredictionName());
            score.setAvatarUrl(pred.getUser() != null ? pred.getUser().getAvatarUrl() : null);
            return score;
        }

        private ParticipantScoreDTO bracketScore(Prediction pred) {
            PredictionDataDTO bracket = pred.getBracketData();
            Edition edition = pred.getEdition();
            if (bracket != null && PredictableBracket.applies(edition)) return customBracketScoringService.score(pred);
            if (!scoresAgainstOfficialBracket(pred)) return emptyScore();
            OfficialResultsService.OfficialResults official = officialFor(pred);
            ParticipantScoreDTO score = emptyScore();
            strategyFor(edition).evaluateScores(score, new CalculationContext(bracket, official.bracket(),
                    official.groupPoints(), official.orderedTeamsPerGroup(), official.bestThirds(), scorersFor(pred),
                    official.roundOf16(), official.quarterFinals(), official.semiFinals(), official.finalists(),
                    official.champion(), scorerChoiceFor(pred)));
            score.setTotal(score.getR1() + score.getR32() + score.getR16() + score.getQf() + score.getSf()
                    + score.getFinals() + score.getScorer());
            // El cuadro de los demás no se ve antes del cierre (igual que en PredictionService).
            if (edition.isLocked()) {
                score.setThirdPlaceMatch(bracket.getThirdPlaceMatch());
                score.setThirdPlaceWinner(bracket.getThirdPlaceWinner());
            }
            return score;
        }

        /** Una estrategia por juego de reglas: en la clasificación global conviven ediciones con reglas distintas. */
        private ScoringStrategy strategyFor(Edition edition) {
            ScoringRuleSet rules = ScoringRuleSet.effectiveForEdition(edition);
            return strategies.computeIfAbsent(rules.toJson(), json -> scoringStrategy.withRules(rules));
        }

        /** El pichichi elegido aparte del cuadro. */
        private void addScorer(ParticipantScoreDTO score, Prediction pred) {
            TopScorerAward.Award award = standaloneScorerAward(pred);
            if (award == null) return;
            score.setScorer(score.getScorer() + award.points());
            score.setTotal(score.getTotal() + award.points());
            log(score, "scorer", award.points(), award.message());
        }

        /** Temporada completa: las zonas de la fase regular, con la tabla congelada al terminarla. */
        private void addStandings(ParticipantScoreDTO score, Prediction pred) {
            Edition edition = pred.getEdition();
            if (pred.getBracketData() == null || edition == null || !edition.playsPhase(SeasonPhase.STANDINGS)) return;
            SeasonStandingsService.Score standings = seasonStandingsFor(pred, pred.getBracketData());
            score.setStandings(standings.points());
            score.setTotal(score.getTotal() + standings.points());
            score.getLog().addAll(standings.log());
        }

        /** Superviviente: puntos por jornada superada, y si ya ha caído. */
        private void addSurvivor(ParticipantScoreDTO score, Prediction pred, List<MatchPrediction> picks) {
            Edition edition = pred.getEdition();
            SurvivorRules.Standing standing = survivors.of(edition,
                    pred.getUser() != null ? pred.getUser().getId() : null, pred.getCreatedAt(), picks);
            int points = standing.survived() * SurvivorRules.Settings.of(edition).roundPoints();
            score.setEliminated(standing.eliminated());
            score.setMatchPoints(points);
            score.setTotal(score.getTotal() + points);
            if (points > 0) log(score, "matchday", points, "Jornadas superadas: " + standing.survived());
        }

        private void addMatches(ParticipantScoreDTO score, List<MatchPrediction> picks) {
            int points = 0;
            for (MatchPrediction pick : picks) {
                Integer awarded = pick.getPointsAwarded();
                if (awarded == null || awarded <= 0) continue;
                points += awarded;
                log(score, "matchday", awarded, pick.getScoringDetails() != null ? pick.getScoringDetails()
                        : "Acierto en partido (+ " + awarded + " pts)");
            }
            score.setMatchPoints(points);
            score.setTotal(score.getTotal() + points);
        }

        private OfficialResultsService.OfficialResults officialFor(Prediction pred) {
            Competition tournament = pred.getEdition().getCompetition();
            return official.computeIfAbsent(tournament.getId(), id -> officialResultsService.current(tournament));
        }

        private List<TopScorerDTO> scorersFor(Prediction pred) {
            if (!pred.getEdition().scoresPichichi()) return Collections.emptyList();
            Competition tournament = pred.getEdition().getCompetition();
            return scorers.computeIfAbsent(tournament.getId(), id -> topScorerService.getTopScorers(tournament));
        }

        /** Puntos de las zonas de una porra de temporada completa, con la tabla congelada leída una vez. */
        private SeasonStandingsService.Score seasonStandingsFor(Prediction pred, PredictionDataDTO data) {
            Edition edition = pred.getEdition();
            Competition competition = edition.getCompetition();
            List<SeasonStanding> frozen = frozenTables.computeIfAbsent(competition.getId(),
                    seasonStandingsService::frozen);
            return SeasonStandingsService.score(data.getStandings(), frozen,
                    SeasonFormat.of(competition), ScoringRuleSet.effectiveForEdition(edition));
        }

        /** Pichichi de la porra: el de su cuadro o el elegido aparte, con el jugador que le asignara el administrador. */
        private ScorerChoice scorerChoiceFor(Prediction pred) {
            Edition edition = pred.getEdition();
            if (edition == null || !edition.scoresPichichi()) return null;
            Map<Long, ScorerPick> rows = scorerPicks.computeIfAbsent(edition.getId(),
                    id -> scorerPickRepository.findByEditionId(id).stream()
                            .collect(Collectors.toMap(ScorerPick::getPredictionId, row -> row)));
            return ScorerChoice.of(edition, pred, rows.get(pred.getId()));
        }

        /** Si la porra tiene pichichi elegido aparte del cuadro (liga por jornadas). */
        private boolean hasStandaloneScorer(Prediction pred) {
            Edition edition = pred.getEdition();
            if (edition == null || !edition.scoresPichichi() || edition.pichichiInBracket()) return false;
            ScorerChoice choice = scorerChoiceFor(pred);
            return choice != null && !choice.isBlank();
        }

        /**
         * Puntos del pichichi de una liga que lo elige aparte (por jornadas): se dan cuando la liga ha
         * terminado, con los goleadores de su competición. Null si no acierta, no ha elegido o aún no toca.
         */
        private TopScorerAward.Award standaloneScorerAward(Prediction pred) {
            if (!hasStandaloneScorer(pred)) return null;
            Edition edition = pred.getEdition();
            ScorerChoice choice = scorerChoiceFor(pred);
            int points = scorerPoints.computeIfAbsent(edition.getId(),
                    id -> ScoringRuleSet.effectiveForEdition(edition).getTopScorerPoints());
            if (points <= 0) return null;
            if (!finished.computeIfAbsent(edition.getId(), id -> leagueClosure.isFinished(edition, Instant.now()))) return null;
            return TopScorerAward.evaluate(choice, scorersFor(pred), null, points);
        }
    }
}
