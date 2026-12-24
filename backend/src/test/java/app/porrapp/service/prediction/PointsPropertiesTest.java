package app.porrapp.service.prediction;

import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.scoring.MatchScoringCalculator;
import app.porrapp.scoring.ScoringRuleSet;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Cuentas de puntos contra un cálculo aparte, con cientos de casos al azar y semilla fija. */
class PointsPropertiesTest {

    private static final Instant START = Instant.parse("2026-02-01T18:00:00Z");

    private final Random random = new Random(20261224);
    private final MatchRepository matches = mock(MatchRepository.class);
    private final TeamRepository teamRepository = mock(TeamRepository.class);
    private final CompetitionTeamRepository competitionTeams = mock(CompetitionTeamRepository.class);
    private final CustomBracketScoringService brackets =
            new CustomBracketScoringService(matches, teamRepository, competitionTeams);

    @Test
    @DisplayName("Partido: cada marcador predicho contra cada resultado, con reglas a cero, con y sin marcador")
    void everyScoreAgainstEveryResult() {
        MatchScoringCalculator calculator = new MatchScoringCalculator();
        int[][] ruleSets = {{5, 3, 1, 1}, {5, 3, 0, 1}, {0, 3, 1, 1}, {5, 0, 0, 1}, {5, 0, 2, 1}, {0, 0, 0, 1},
                {1000, 1000, 1000, 1}, {5, 3, 1, 0}, {5, 0, 1, 0}};
        for (int[] r : ruleSets) {
            ScoringRuleSet rules = ScoringRuleSet.builder().exactScorePoints(r[0]).correctSignPoints(r[1])
                    .goalDiffBonusPoints(r[2]).scorePrediction(r[3]).build();
            for (int cell = 0; cell < 5 * 5 * 5 * 5; cell++) {
                int ph = cell % 5;
                int pa = cell / 5 % 5;
                int h = cell / 25 % 5;
                int a = cell / 125;
                boolean sign = Integer.signum(ph - pa) == Integer.signum(h - a);
                int expected = !sign ? 0
                        : r[3] == 0 ? r[1]
                        : ph == h && pa == a ? r[0]
                        : r[1] + (h != a && ph - pa == h - a ? r[2] : 0);
                var result = calculator.calculate(ph, pa, h, a, rules);
                assertThat(result.totalPoints()).as("%d-%d y acaba %d-%d", ph, pa, h, a).isEqualTo(expected);
                assertThat(result.correctSign()).isEqualTo(sign);
                assertThat(result.exactScore()).isEqualTo(ph == h && pa == a);
                String only = ph > pa ? "1" : ph == pa ? "X" : "2";
                assertThat(calculator.calculateSign(only, h, a, rules).totalPoints()).isEqualTo(sign ? r[1] : 0);
            }
        }
    }

    @Test
    @DisplayName("Cuadro propio: el total es la suma del desglose y del cálculo aparte; corregir y volver no cambia nada")
    void ownBracketsAddUp() {
        for (int run = 0; run < 200; run++) {
            Competition competition = Competition.builder().id(9L).ownerLeague(League.builder().id(7L).build()).build();
            ScoringRuleSet rules = randomRules();
            int[] byDistance = {rules.getChampionPoints(), rules.getSemiFinalPoints(), rules.getQuarterFinalPoints(),
                    rules.getRoundOf16Points()};
            int depth = 1 + random.nextInt(4);
            List<Team> alive = teams(1 << depth);
            List<Match> fixtures = new ArrayList<>();
            List<List<String>> picks = new ArrayList<>();
            List<Team> picked = alive;
            int playedRounds = random.nextInt(depth + 1);
            int expected = 0;
            List<Team> finalists = List.of();
            Match last = null;
            for (int round = 1; round <= depth; round++) {
                List<Team> chosen = winners(picked);
                picks.add(chosen.stream().map(Team::getName).toList());
                if (round == depth) finalists = picked;
                if (round <= playedRounds) {
                    List<Team> passed = winners(alive);
                    for (int tie = 0; tie < passed.size(); tie++) {
                        last = tie(competition, "bracket-" + round, alive.get(2 * tie), alive.get(2 * tie + 1), passed.get(tie));
                        fixtures.add(last);
                    }
                    expected += (int) chosen.stream().filter(passed::contains).count() * byDistance[depth - round];
                    alive = passed;
                }
                picked = chosen;
            }
            if (playedRounds == depth) {
                Team loser = last.getWinnerTeam() == last.getHomeTeam() ? last.getAwayTeam() : last.getHomeTeam();
                if (finalists.contains(loser) && picked.get(0) != loser) expected += rules.getRunnerUpPoints();
            }
            Prediction prediction = prediction(competition, picks, rules, null);
            when(matches.findByCompetitionId(9L)).thenReturn(fixtures);

            assertAddsUp(brackets.score(prediction), expected);
            if (last == null) continue;
            Team winner = last.getWinnerTeam();
            last.setWinnerTeam(winner == last.getHomeTeam() ? last.getAwayTeam() : last.getHomeTeam());
            assertThat(sum(brackets.score(prediction))).isEqualTo(brackets.score(prediction).getTotal());
            last.setWinnerTeam(winner);
            assertAddsUp(brackets.score(prediction), expected);
        }
    }

    @Test
    @DisplayName("Eliminatorias sorteadas: a un partido o a doble, pasa quien marca la vuelta aunque la ida la ganara el otro")
    void drawnKnockoutsAddUp() {
        Map<String, Integer> size = Map.of("r16", 8, "qf", 4, "sf", 2, "final", 1);
        for (int run = 0; run < 200; run++) {
            Competition cup = Competition.builder().id(5L).externalId("uefa.champions").season("2025/26").build();
            ScoringRuleSet rules = randomRules();
            List<Match> fixtures = new ArrayList<>();
            List<List<String>> picks = new ArrayList<>();
            List<Team> alive = teams(16);
            int expected = 0;
            int week = 0;
            int playedRounds = random.nextInt(5);
            for (String round : List.of("r16", "qf", "sf", "final")) {
                if (alive.size() / 2 != size.get(round)) break;
                boolean played = playedRounds-- > 0;
                List<Team> passed = winners(alive);
                List<String> row = new ArrayList<>();
                for (int tie = 0; tie < passed.size(); tie++) {
                    Team home = alive.get(2 * tie);
                    Team away = alive.get(2 * tie + 1);
                    Instant date = START.plus(Duration.ofDays(7L * week));
                    if (!"final".equals(round)) {
                        // La ida puede quedar en empate o ganarla el que luego cae.
                        Match first = tie(cup, round, home, away, random.nextBoolean() ? null : home);
                        first.setMatchDate(date);
                        first.setFinished(played);
                        fixtures.add(first);
                    }
                    Match second = tie(cup, round, away, home, played ? passed.get(tie) : null);
                    second.setMatchDate(date.plus(Duration.ofDays(7)));
                    second.setFinished(played);
                    fixtures.add(second);
                    Team pick = random.nextInt(5) == 0 ? null : random.nextBoolean() ? home : away;
                    row.add(pick == null ? null : pick.getName());
                    if (played && pick == passed.get(tie)) expected += DrawnKnockout.points(round, rules);
                }
                picks.add(row);
                if (!played) break;
                alive = passed;
                week += 3;
            }
            when(matches.findByCompetitionId(5L)).thenReturn(fixtures);
            assertAddsUp(brackets.score(prediction(cup, picks, rules, START.minus(Duration.ofDays(9)))), expected);
        }
    }

    private long nextId = 1;

    private Match tie(Competition competition, String round, Team home, Team away, Team winner) {
        return Match.builder().id(nextId++).competition(competition).round(round).homeTeam(home).awayTeam(away)
                .homeScore(1).awayScore(1).winnerTeam(winner).finished(winner != null).build();
    }

    private List<Team> teams(int count) {
        List<Team> teams = new ArrayList<>();
        for (int i = 1; i <= count; i++) teams.add(Team.builder().id((long) i).name("Equipo " + i).build());
        Collections.shuffle(teams, random);
        return teams;
    }

    private List<Team> winners(List<Team> paired) {
        List<Team> winners = new ArrayList<>();
        for (int i = 0; i < paired.size(); i += 2) winners.add(paired.get(i + random.nextInt(2)));
        return winners;
    }

    private ScoringRuleSet randomRules() {
        return ScoringRuleSet.builder().roundOf32Points(random.nextInt(4)).roundOf16Points(random.nextInt(20))
                .quarterFinalPoints(random.nextInt(30)).semiFinalPoints(random.nextInt(40))
                .championPoints(random.nextInt(60)).runnerUpPoints(random.nextInt(3) * 10).build();
    }

    private static Prediction prediction(Competition competition, List<List<String>> picks, ScoringRuleSet rules,
                                         Instant created) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(picks);
        return Prediction.builder().bracketData(data).edition(Edition.builder().id(1L).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).createdAt(created).scoringRulesJson(rules.toJson()).build()).build();
    }

    private static int sum(ParticipantScoreDTO score) {
        return score.getLog().stream().mapToInt(ParticipantScoreDTO.LogEntry::getAmount).sum();
    }

    private static void assertAddsUp(ParticipantScoreDTO score, int expected) {
        assertThat(score.getTotal()).isEqualTo(expected);
        assertThat(sum(score)).as("la suma del desglose").isEqualTo(expected);
    }
}
