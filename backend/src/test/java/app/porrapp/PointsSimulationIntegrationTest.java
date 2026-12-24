package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.LeagueSummaryDTO;
import app.porrapp.dto.MatchdayPointsDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.service.league.LeagueScoringService;
import app.porrapp.service.league.LeagueSummaryService;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.MatchPointsService;
import app.porrapp.service.prediction.MatchdayBreakdownService;
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Random;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Ligas al azar (semilla fija) con todo lo que le pasa a un partido: en juego, acabado, corregido, aplazado y
 * con reglas nuevas a mitad. Tras cada paso, clasificación, desglose, jornadas y resumen dicen lo mismo.
 */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class PointsSimulationIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeaderboardService leaderboard;
    @Autowired private MatchdayBreakdownService breakdown;
    @Autowired private LeagueSummaryService summaries;
    @Autowired private LeagueScoringService scoring;
    @Autowired private MatchPointsService points;
    @Autowired private ScoreInvalidationService invalidation;
    @Autowired private LeagueRepository leagues;
    @Autowired private EditionRepository editions;
    @Autowired private CompetitionRepository competitions;
    @Autowired private TeamRepository teams;
    @Autowired private MatchRepository matches;
    @Autowired private MembershipRepository memberships;
    @Autowired private PredictionRepository predictions;
    @Autowired private MatchPredictionRepository picks;
    @Autowired private UserAccountRepository users;

    private static final int ROUNDS = 5;
    private static final int PLAYERS = 6;

    private Random random;
    private League league;
    private Edition edition;
    private Competition competition;
    private ScoringRuleSet rules;
    private final List<UserAccount> people = new ArrayList<>();
    private final List<Match> fixtures = new ArrayList<>();
    /** Lo que predijo cada porra en cada partido, para el cálculo aparte. */
    private final Map<Long, Map<Long, MatchPrediction>> chosen = new HashMap<>();

    @ParameterizedTest
    @ValueSource(longs = {1, 2})
    @DisplayName("Jornadas de fútbol: guardado = recalculado = cálculo aparte = desglose = jornadas = resumen")
    void matchdays(long seed) {
        season(seed, PoolFormat.MATCH_DAY);
        for (int step = 0; step < 12; step++) {
            somethingHappens();
            check(this::footballTotal);
        }
    }

    @ParameterizedTest
    @ValueSource(longs = {11, 12})
    @DisplayName("Superviviente: también con partidos en juego, aplazados y corregidos")
    void survivor(long seed) {
        season(seed, PoolFormat.SURVIVOR);
        for (int step = 0; step < 12; step++) {
            somethingHappens();
            check(null);
        }
    }

    private void season(long seed, PoolFormat format) {
        random = new Random(seed);
        String key = UUID.randomUUID().toString().substring(0, 8);
        for (int i = 0; i < PLAYERS; i++) {
            people.add(users.save(UserAccount.builder().googleEmail(i + key + "@test.invalid").googleName("P" + i)
                    .participantName("Persona " + i + key).build()));
        }
        league = leagues.save(League.builder().name("Azar " + key).joinCode(key.toUpperCase())
                .adminUser(people.get(0)).build());
        competition = competitions.save(Competition.builder().name("Azar " + key).externalId("azar" + key + ".1")
                .formatType("LEAGUE").season("2026/27").build());
        rules = rules();
        edition = editions.save(Edition.builder().league(league).competition(competition).poolFormat(format)
                .scoringRulesJson(rules.toJson()).build());
        List<Team> clubs = new ArrayList<>();
        for (int i = 0; i < 6; i++) clubs.add(teams.save(Team.builder().name("Club " + i + key).competition(competition).build()));
        Instant first = Instant.now().minus(Duration.ofDays(50));
        for (int round = 0; round < ROUNDS; round++) {
            for (int game = 0; game < 3; game++) {
                fixtures.add(matches.save(Match.builder().competition(competition).round("Jornada " + (round + 1))
                        .homeTeam(clubs.get(game)).awayTeam(clubs.get(3 + (game + round) % 3))
                        .matchDate(first.plus(Duration.ofDays(7L * round)).plus(Duration.ofHours(2L * game))).build()));
            }
        }
        for (UserAccount person : people) {
            // Uno entra con la liga a medias.
            memberships.save(Membership.builder().id(new Membership.MembershipId(person.getId(), league.getId()))
                    .user(person).league(league).role("MEMBER")
                    .joinedAt(first.plus(Duration.ofDays(person == people.get(1) ? 10 : -10))).build());
            // Y otra no predice nunca.
            if (person == people.get(2)) continue;
            Prediction pool = predictions.save(Prediction.builder().user(person).edition(edition).name("Porra").build());
            Map<Long, MatchPrediction> own = new HashMap<>();
            for (int round = 0; round < ROUNDS; round++) {
                int only = random.nextInt(4);
                for (int game = 0; game < 3; game++) {
                    if (format == PoolFormat.SURVIVOR ? game != only : random.nextInt(4) == 0) continue;
                    Match match = fixtures.get(3 * round + game);
                    MatchPrediction pick = MatchPrediction.builder().prediction(pool).match(match).build();
                    if (format == PoolFormat.SURVIVOR) {
                        pick.setPredictionSign(random.nextBoolean() ? "1" : "2");
                    } else {
                        int home = random.nextInt(4);
                        int away = random.nextInt(4);
                        pick.setPredictionSign(home > away ? "1" : home == away ? "X" : "2");
                        if (random.nextInt(3) > 0) {
                            pick.setHomeScore(home);
                            pick.setAwayScore(away);
                        }
                    }
                    own.put(match.getId(), picks.save(pick));
                }
            }
            chosen.put(pool.getId(), own);
        }
    }

    private ScoringRuleSet rules() {
        return ScoringRuleSet.builder().exactScorePoints(random.nextInt(8)).correctSignPoints(random.nextInt(4))
                .goalDiffBonusPoints(random.nextInt(3)).scorePrediction(random.nextInt(4) == 0 ? 0 : 1)
                .survivorRoundPoints(random.nextInt(4)).survivorLives(1 + random.nextInt(3))
                .survivorDrawSurvives(random.nextInt(2)).build();
    }

    private void somethingHappens() {
        Match match = matches.findById(fixtures.get(random.nextInt(fixtures.size())).getId()).orElseThrow();
        switch (random.nextInt(7)) {
            case 0, 1 -> play(match, random.nextInt(4), random.nextInt(4), MatchStatusNormalized.LIVE);
            case 2, 3 -> play(match, random.nextInt(4), random.nextInt(4), MatchStatusNormalized.FINISHED);
            case 4 -> postpone(match);
            case 5 -> {
                // Con un partido en juego: sus puntos provisionales también cambian.
                play(match, 2, 1, MatchStatusNormalized.LIVE);
                rules = rules();
                scoring.updateScoring(league.getId(), rules, people.get(0).getGoogleEmail());
            }
            default -> {
                // Resultado corregido y devuelto al anterior: todo queda como estaba.
                play(match, 2, 1, MatchStatusNormalized.FINISHED);
                List<List<Object>> before = totals();
                play(match, random.nextInt(4), random.nextInt(4), MatchStatusNormalized.FINISHED);
                totals();
                play(match, 2, 1, MatchStatusNormalized.FINISHED);
                assertThat(totals()).isEqualTo(before);
            }
        }
    }

    private void play(Match match, int home, int away, MatchStatusNormalized status) {
        match.setHomeScore(home);
        match.setAwayScore(away);
        match.setStatus(status);
        match.setFinished(status == MatchStatusNormalized.FINISHED);
        points.evaluatePredictionsForMatch(matches.save(match));
        invalidation.invalidateCompetition(competition.getId());
    }

    private void postpone(Match match) {
        match.setHomeScore(null);
        match.setAwayScore(null);
        match.setStatus(MatchStatusNormalized.POSTPONED);
        match.setFinished(false);
        points.clearMatchPoints(matches.save(match));
        invalidation.invalidateCompetition(competition.getId());
    }

    private List<List<Object>> totals() {
        return leaderboard.getLeaderboard(league.getId()).stream()
                .map(row -> List.<Object>of(row.getUserId(), row.getTotal(), row.getMatchPoints(), row.isEliminated())).toList();
    }

    private interface Expected {
        int total(Long predictionId, Map<Long, Match> now);
    }

    private int footballTotal(Long predictionId, Map<Long, Match> now) {
        return chosen.get(predictionId).entrySet().stream().mapToInt(entry -> {
            Match match = now.get(entry.getKey());
            MatchPrediction pick = entry.getValue();
            if (match.getHomeScore() == null) return 0;
            int home = match.getHomeScore();
            int away = match.getAwayScore();
            if (!pick.getPredictionSign().equals(home > away ? "1" : home == away ? "X" : "2")) return 0;
            if (pick.getHomeScore() == null || rules.getScorePrediction() == 0) return rules.getCorrectSignPoints();
            if (pick.getHomeScore() == home && pick.getAwayScore() == away) return rules.getExactScorePoints();
            return rules.getCorrectSignPoints()
                    + (home != away && pick.getHomeScore() - pick.getAwayScore() == home - away ? rules.getGoalDiffBonusPoints() : 0);
        }).sum();
    }

    private void check(Expected expected) {
        List<List<Object>> stored = totals();
        // Sin invalidar nada: la segunda lectura sale de los puntos ya guardados en la base de datos.
        invalidation.evictLeaderboardAfterCommit(league.getId());
        assertThat(totals()).as("los puntos guardados").isEqualTo(stored);
        List<ParticipantScoreDTO> rows = leaderboard.getLeaderboard(league.getId());
        assertThat(rows).hasSize(PLAYERS);
        var logs = leaderboard.getLeaderboardLogs(league.getId(), UUID.randomUUID().toString());
        List<MatchdayPointsDTO> matchdays = breakdown.getMatchdayBreakdown(league.getId());
        Map<Long, Match> now = new HashMap<>();
        matches.findByCompetitionId(competition.getId()).forEach(match -> now.put(match.getId(), match));
        for (ParticipantScoreDTO row : rows) {
            if (row.getId() == null) {
                assertThat(row.getTotal()).isZero();
                continue;
            }
            if (expected != null) assertThat(row.getTotal()).as("cálculo aparte").isEqualTo(expected.total(row.getId(), now));
            assertThat(logs.getOrDefault(row.getId(), List.of()).stream().mapToInt(ParticipantScoreDTO.LogEntry::getAmount).sum())
                    .as("suma del desglose").isEqualTo(row.getTotal());
            assertThat(matchdays.stream().mapToInt(day -> day.getPointsByPrediction().getOrDefault(row.getId(), 0)).sum())
                    .as("suma de las jornadas").isEqualTo(row.getTotal());
        }
        UserAccount person = people.get(random.nextInt(people.size()));
        LeagueSummaryDTO summary = summaries.summaries(person.getGoogleEmail()).getFirst();
        rows.stream().filter(row -> row.getId() != null && Objects.equals(row.getUserId(), person.getId())).findFirst()
                .ifPresent(mine -> {
                    assertThat(leaderboard.calculateScoreForPrediction(mine.getId()).getTotal()).isEqualTo(mine.getTotal());
                    assertThat(summary.points()).isEqualTo(mine.getTotal());
                    assertThat(summary.rank()).isEqualTo(1 + (int) rows.stream().map(ParticipantScoreDTO::getTotal)
                            .filter(total -> total > mine.getTotal()).distinct().count());
                });
        invalidation.invalidateEdition(edition.getId());
        assertThat(totals()).as("recalculado desde cero").isEqualTo(stored);
    }
}
