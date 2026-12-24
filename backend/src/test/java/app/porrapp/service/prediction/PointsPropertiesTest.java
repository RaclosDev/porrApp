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

    @Test
    @DisplayName("Playoffs de la NBA: play-in y series de 4 a 7 partidos; el extra, solo con ganador y partidos exactos")
    void nbaSeriesAddUp() {
        Map<String, Integer> size = Map.of("playin", 6, "r16", 8, "qf", 4, "sf", 2, "final", 1);
        int exactHits = 0;
        for (int run = 0; run < 300; run++) {
            Competition nba = Competition.builder().id(6L).externalId("nba").formatType("TOURNAMENT").season("2025/26").build();
            ScoringRuleSet rules = randomRules();
            rules.setNbaPlayInPoints(random.nextInt(10));
            rules.setNbaFirstRoundPoints(random.nextInt(20));
            rules.setNbaConferenceSemifinalPoints(random.nextInt(30));
            rules.setNbaConferenceFinalPoints(random.nextInt(40));
            rules.setNbaFinalsPoints(random.nextInt(60));
            rules.setNbaFirstRoundExactPoints(random.nextInt(5));
            rules.setNbaConferenceSemifinalExactPoints(random.nextInt(10));
            rules.setNbaConferenceFinalExactPoints(random.nextInt(15));
            rules.setNbaFinalsExactPoints(random.nextInt(25));
            Map<String, int[]> worth = Map.of("playin", new int[]{rules.getNbaPlayInPoints(), 0},
                    "r16", new int[]{rules.getNbaFirstRoundPoints(), rules.getNbaFirstRoundExactPoints()},
                    "qf", new int[]{rules.getNbaConferenceSemifinalPoints(), rules.getNbaConferenceSemifinalExactPoints()},
                    "sf", new int[]{rules.getNbaConferenceFinalPoints(), rules.getNbaConferenceFinalExactPoints()},
                    "final", new int[]{rules.getNbaFinalsPoints(), rules.getNbaFinalsExactPoints()});
            List<Match> fixtures = new ArrayList<>();
            List<List<String>> picks = new ArrayList<>();
            List<List<Integer>> games = new ArrayList<>();
            int expected = 0;
            int week = 0;
            int playedRounds = random.nextInt(6);
            for (String round : List.of("playin", "r16", "qf", "sf", "final")) {
                boolean played = playedRounds-- > 0;
                List<Team> teams = teams(2 * size.get(round));
                List<String> row = new ArrayList<>();
                List<Integer> rowGames = new ArrayList<>();
                for (int tie = 0; tie < size.get(round); tie++) {
                    Team home = teams.get(2 * tie);
                    Team away = teams.get(2 * tie + 1);
                    boolean series = !"playin".equals(round);
                    // Una serie a medias (sin cuarta victoria) no puntúa todavía.
                    boolean decided = played && random.nextInt(6) > 0;
                    int length = series ? 4 + random.nextInt(4) : 1;
                    Team winner = random.nextBoolean() ? home : away;
                    for (int game = 1; game <= (series ? 7 : 1); game++) {
                        boolean last = game == length;
                        Match match = tie(nba, round, game % 2 == 1 ? home : away, game % 2 == 1 ? away : home,
                                decided && last ? winner : null);
                        match.setMatchDate(START.plus(Duration.ofDays(14L * week + game)));
                        // Los «si hace falta» se quedan sin jugar.
                        match.setFinished(played && (decided ? game <= length : series && game < length));
                        fixtures.add(match);
                    }
                    Team pick = random.nextInt(5) == 0 ? null : random.nextBoolean() ? home : away;
                    Integer inGames = series && random.nextInt(5) > 0 ? 4 + random.nextInt(4) : null;
                    row.add(pick == null ? null : pick.getName());
                    rowGames.add(inGames);
                    if (decided && pick == winner) {
                        expected += worth.get(round)[0];
                        if (inGames != null && inGames == length) {
                            expected += worth.get(round)[1];
                            exactHits++;
                        }
                    }
                }
                picks.add(row);
                games.add(rowGames);
                week++;
            }
            when(matches.findByCompetitionId(6L)).thenReturn(fixtures);
            Prediction prediction = prediction(nba, picks, rules, START.minus(Duration.ofDays(9)));
            prediction.getBracketData().setCustomSeriesGames(games);
            assertAddsUp(brackets.score(prediction), expected);
        }
        assertThat(exactHits).isPositive();
    }

    @Test
    @DisplayName("Grupo propio: un puesto empatado en todo no puntúa a nadie, y los demás sí; quien pasa cuenta igual")
    void fullyTiedPlacesDoNotScore() {
        Competition competition = Competition.builder().id(9L).ownerLeague(League.builder().id(7L).build()).build();
        List<Team> group = new ArrayList<>();
        for (long id = 1; id <= 4; id++) group.add(Team.builder().id(id).name("ABCD".substring((int) id - 1, (int) id)).build());
        when(teamRepository.findByCompetitionIdOrderByNameAsc(9L)).thenReturn(group);
        when(competitionTeams.groupByTeamId(9L)).thenReturn(Map.of(1L, "Norte", 2L, "Norte", 3L, "Norte", 4L, "Norte"));
        ScoringRuleSet rules = ScoringRuleSet.builder().groupExactPositionPoints(7).groupQualifierPoints(4).build();
        for (List<String> order : permutations("ABCD")) {
            // Todos empatan a uno: empate total a cuatro. Pasan A y B, que es lo único que se puede acertar.
            List<Match> fixtures = new ArrayList<>();
            for (int i = 0; i < 4; i++) for (int j = i + 1; j < 4; j++) fixtures.add(groupMatch(competition, group.get(i), group.get(j), 1, 1));
            fixtures.add(tie(competition, "bracket-1", group.get(0), group.get(1), null));
            when(matches.findByCompetitionId(9L)).thenReturn(fixtures);
            int through = 4 * (int) order.subList(0, 2).stream().filter(List.of("A", "B")::contains).count();
            assertAddsUp(brackets.score(groupPrediction(competition, order, rules)), through);

            // A gana a todos y D pierde con todos; B y C empatan entre sí y en todo lo demás.
            fixtures.clear();
            fixtures.add(groupMatch(competition, group.get(0), group.get(1), 2, 0));
            fixtures.add(groupMatch(competition, group.get(0), group.get(2), 2, 0));
            fixtures.add(groupMatch(competition, group.get(0), group.get(3), 2, 0));
            fixtures.add(groupMatch(competition, group.get(1), group.get(2), 1, 1));
            fixtures.add(groupMatch(competition, group.get(1), group.get(3), 3, 0));
            fixtures.add(groupMatch(competition, group.get(2), group.get(3), 3, 0));
            fixtures.add(tie(competition, "bracket-1", group.get(0), group.get(2), null));
            int throughNow = 4 * (int) order.subList(0, 2).stream().filter(List.of("A", "C")::contains).count();
            int places = ("A".equals(order.get(0)) ? 7 : 0) + ("D".equals(order.get(3)) ? 7 : 0);
            assertAddsUp(brackets.score(groupPrediction(competition, order, rules)), throughNow + places);
        }
    }

    private static List<List<String>> permutations(String letters) {
        if (letters.isEmpty()) return List.of(List.of());
        List<List<String>> all = new ArrayList<>();
        for (int i = 0; i < letters.length(); i++) {
            for (List<String> rest : permutations(letters.substring(0, i) + letters.substring(i + 1))) {
                List<String> one = new ArrayList<>(List.of(letters.substring(i, i + 1)));
                one.addAll(rest);
                all.add(one);
            }
        }
        return all;
    }

    private Match groupMatch(Competition competition, Team home, Team away, int homeScore, int awayScore) {
        return Match.builder().id(nextId++).competition(competition).round("group").groupName("Norte").homeTeam(home)
                .awayTeam(away).homeScore(homeScore).awayScore(awayScore).finished(true).build();
    }

    private static Prediction groupPrediction(Competition competition, List<String> order, ScoringRuleSet rules) {
        Prediction prediction = prediction(competition, List.of(), rules, null);
        prediction.getBracketData().setGroups(Map.of("Norte", order));
        return prediction;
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
