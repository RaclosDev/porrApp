package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.LeagueSummaryDTO;
import app.porrapp.dto.MatchdayPointsDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.EditionCompetition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.SeasonFormat;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.SeasonStanding;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionCompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.SeasonStandingRepository;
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
import org.junit.jupiter.params.provider.CsvSource;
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
import java.util.Collections;
import java.util.EnumSet;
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
    @Autowired private EditionCompetitionRepository editionCompetitions;
    @Autowired private SeasonStandingRepository standings;

    private static final int ROUNDS = 5;
    private static final int PLAYERS = 6;

    /** Qué se juega; {@code externalId}, el del proveedor si las reglas dependen de él. */
    private enum Kind {
        FOOTBALL(null), SURVIVOR(null), SEVERAL(null), NFL("nfl"), NBA("nba.regular"), TENNIS("tennis.atp.172"),
        SEASON("uefa.europa.conf");

        private final String externalId;

        Kind(String externalId) {
            this.externalId = externalId;
        }
    }

    private Kind kind;
    private Random random;
    private League league;
    private Edition edition;
    private Competition competition;
    private ScoringRuleSet rules;
    private final List<UserAccount> people = new ArrayList<>();
    private final List<Match> fixtures = new ArrayList<>();
    /** Lo que predijo cada porra en cada partido, para el cálculo aparte. */
    private final Map<Long, Map<Long, MatchPrediction>> chosen = new HashMap<>();
    /** Las competiciones de la liga: la principal y, si junta varias, las demás. */
    private final List<Competition> played = new ArrayList<>();
    /** Temporada completa: zonas y cuadro de cada porra, los 36 equipos y los cruces con sus partidos. */
    private final Map<Long, PredictionDataDTO> brackets = new HashMap<>();
    private final List<Team> clubs = new ArrayList<>();
    private final List<List<List<Long>>> ties = new ArrayList<>();

    @ParameterizedTest
    @ValueSource(longs = {1, 2})
    @DisplayName("Jornadas de fútbol: guardado = recalculado = cálculo aparte = desglose = jornadas = resumen")
    void matchdays(long seed) {
        season(seed, Kind.FOOTBALL);
        for (int step = 0; step < 8; step++) {
            somethingHappens();
            check(this::footballTotal);
        }
    }

    @ParameterizedTest
    @ValueSource(longs = {11, 12})
    @DisplayName("Superviviente: también con partidos en juego, aplazados y corregidos")
    void survivor(long seed) {
        season(seed, Kind.SURVIVOR);
        for (int step = 0; step < 8; step++) {
            somethingHappens();
            check(null);
        }
    }

    @ParameterizedTest
    @CsvSource({"SEVERAL,21", "SEVERAL,22", "NFL,31", "NBA,32", "TENNIS,41", "TENNIS,42", "SEASON,51", "SEASON,52", "SEASON,53"})
    @DisplayName("Varias competiciones, NFL, NBA, tenis y temporada completa con sus tres fases: lo mismo")
    void otherLeagues(Kind league, long seed) {
        season(seed, league);
        int points = 0;
        int zones = 0;
        int knockouts = 0;
        for (int step = 0; step < 12; step++) {
            if (league == Kind.SEASON && random.nextBoolean()) seasonMoves();
            else somethingHappens();
            check(this::expectedTotal);
            for (ParticipantScoreDTO row : leaderboard.getLeaderboard(this.league.getId())) {
                points += row.getMatchPoints();
                if (league != Kind.SEASON || row.getId() == null) continue;
                zones += row.getStandings();
                knockouts += row.getR32();
            }
        }
        if (league == Kind.SEASON) {
            assertThat(zones).as("puntos de zonas").isPositive();
            assertThat(knockouts).as("puntos de eliminatorias").isPositive();
        }
        assertThat(points).as("la simulación reparte puntos").isPositive();
    }

    private void season(long seed, Kind kind) {
        this.kind = kind;
        PoolFormat format = kind == Kind.SURVIVOR ? PoolFormat.SURVIVOR : kind == Kind.SEASON ? PoolFormat.SEASON : PoolFormat.MATCH_DAY;
        random = new Random(seed);
        String key = UUID.randomUUID().toString().substring(0, 8);
        for (int i = 0; i < PLAYERS; i++) {
            people.add(users.save(UserAccount.builder().googleEmail(i + key + "@test.invalid").googleName("P" + i)
                    .participantName("Persona " + i + key).build()));
        }
        league = leagues.save(League.builder().name("Azar " + key).joinCode(key.toUpperCase())
                .adminUser(people.get(0)).build());
        // Con el id de una competición de verdad va archivada: solo la vigente lo tiene en exclusiva.
        competition = competitions.save(Competition.builder().name("Azar " + key)
                .externalId(kind.externalId == null ? "azar" + key + ".1" : kind.externalId)
                .archivedAt(kind.externalId == null ? null : Instant.now())
                .formatType(kind == Kind.TENNIS ? "TOURNAMENT" : "LEAGUE").season("2026/27").build());
        played.add(competition);
        if (kind == Kind.SEVERAL) {
            for (int i = 2; i < 4; i++) {
                played.add(competitions.save(Competition.builder().name("Azar " + i + key)
                        .externalId("azar" + key + "." + i).formatType("LEAGUE").season("2026/27").build()));
            }
        }
        Instant first = Instant.now().minus(Duration.ofDays(50));
        rules = rules();
        edition = editions.save(Edition.builder().league(league).competition(competition).poolFormat(format)
                .scoringRulesJson(rules.toJson()).multiCompetition(kind == Kind.SEVERAL)
                .createdAt(first.minus(Duration.ofDays(20)))
                .seasonPhases(kind == Kind.SEASON ? EnumSet.allOf(SeasonPhase.class) : EnumSet.noneOf(SeasonPhase.class)).build());
        if (kind == Kind.SEVERAL) {
            played.forEach(one -> editionCompetitions.save(new EditionCompetition(
                    new EditionCompetition.Key(edition.getId(), one.getId()))));
        }
        for (int i = 0; i < (kind == Kind.SEASON ? 36 : 6); i++) clubs.add(teams.save(Team.builder().name("Club " + i + key).competition(competition).build()));
        for (int round = 0; round < ROUNDS; round++) {
            for (int game = 0; game < 3; game++) {
                fixtures.add(matches.save(Match.builder().competition(played.get(game % played.size())).round(roundName(round))
                        .homeTeam(clubs.get(game)).awayTeam(clubs.get(3 + (game + round) % 3))
                        .matchDate(first.plus(Duration.ofDays(7L * round)).plus(Duration.ofHours(2L * game))).build()));
            }
        }
        if (kind == Kind.SEASON) drawKnockouts(first.plus(Duration.ofDays(38)));
        for (UserAccount person : people) {
            // Uno entra con la liga a medias.
            memberships.save(Membership.builder().id(new Membership.MembershipId(person.getId(), league.getId()))
                    .user(person).league(league).role("MEMBER")
                    .joinedAt(first.plus(Duration.ofDays(person == people.get(1) ? 10 : -10))).build());
            // Y otra no predice nunca.
            if (person == people.get(2)) continue;
            Prediction pool = predictions.save(Prediction.builder().user(person).edition(edition).name("Porra")
                    .bracketData(kind == Kind.SEASON ? seasonPicks(person == people.get(3)) : null).build());
            brackets.put(pool.getId(), pool.getBracketData());
            Map<Long, MatchPrediction> own = new HashMap<>();
            for (int round = 0; round < ROUNDS; round++) {
                int only = random.nextInt(4);
                for (int game = 0; game < 3; game++) {
                    if (format == PoolFormat.SURVIVOR ? game != only : random.nextInt(4) == 0) continue;
                    Match match = fixtures.get(3 * round + game);
                    MatchPrediction pick = MatchPrediction.builder().prediction(pool).match(match).build();
                    if (kind == Kind.TENNIS) {
                        boolean home = random.nextBoolean();
                        pick.setPredictionSign(home ? "1" : "2");
                        if (random.nextInt(3) > 0) {
                            pick.setHomeScore(home ? 3 : random.nextInt(3));
                            pick.setAwayScore(home ? random.nextInt(3) : 3);
                        }
                    } else if (format == PoolFormat.SURVIVOR || kind == Kind.NFL || kind == Kind.NBA) {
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

    private String roundName(int round) {
        return switch (kind) {
            case TENNIS -> List.of("r32", "r16", "qf", "sf", "final").get(round);
            case NFL, NBA -> "Semana " + (round + 1);
            default -> "Jornada " + (round + 1);
        };
    }

    /** Cuartos, semifinales y final, con ida y vuelta menos la final. */
    private void drawKnockouts(Instant from) {
        int day = 0;
        for (String round : List.of("qf", "sf", "final")) {
            int count = "qf".equals(round) ? 4 : "sf".equals(round) ? 2 : 1;
            List<List<Long>> drawn = new ArrayList<>();
            for (int tie = 0; tie < count; tie++) {
                List<Long> legs = new ArrayList<>();
                for (int leg = 0; leg < ("final".equals(round) ? 1 : 2); leg++) {
                    Team one = clubs.get(2 * tie);
                    Team other = clubs.get(2 * tie + 1);
                    legs.add(matches.save(Match.builder().competition(competition).round(round)
                            .homeTeam(leg == 0 ? one : other).awayTeam(leg == 0 ? other : one)
                            .matchDate(from.plus(Duration.ofDays(day + leg))).build()).getId());
                }
                drawn.add(legs);
            }
            ties.add(drawn);
            day += 3;
        }
    }

    /** Zonas y cuadro al azar; {@code incomplete}: le falta un equipo por colocar, así que nada se deduce. */
    private PredictionDataDTO seasonPicks(boolean incomplete) {
        List<Long> order = new ArrayList<>(clubs.stream().map(Team::getId).toList());
        Collections.shuffle(order, random);
        PredictionDataDTO data = new PredictionDataDTO();
        data.setStandings(Map.of("", Map.of("direct", List.copyOf(order.subList(0, 8)),
                "playoff", List.copyOf(order.subList(8, incomplete ? 23 : 24)))));
        List<List<String>> rounds = new ArrayList<>();
        for (List<List<Long>> round : ties) {
            List<String> row = new ArrayList<>();
            for (int tie = 0; tie < round.size(); tie++) {
                row.add(random.nextInt(5) == 0 ? null : clubs.get(2 * tie + random.nextInt(2)).getName());
            }
            rounds.add(row);
        }
        data.setCustomRounds(rounds);
        return data;
    }

    /** Se congela o se rehace la tabla, o se decide, se corrige o se deshace un cruce. */
    private void seasonMoves() {
        if (random.nextInt(3) == 0) {
            boolean frozen = !standings.findByIdCompetitionId(competition.getId()).isEmpty();
            standings.deleteAll(standings.findByIdCompetitionId(competition.getId()));
            if (!frozen || random.nextInt(3) > 0) {
                List<Team> table = new ArrayList<>(clubs);
                Collections.shuffle(table, random);
                SeasonFormat format = SeasonFormat.of(competition);
                for (int rank = 1; rank <= table.size(); rank++) {
                    standings.save(new SeasonStanding(new SeasonStanding.Key(competition.getId(), "", table.get(rank - 1).getId()),
                            rank, format.zoneOf(rank, table.size()).key(), Instant.now()));
                }
            }
        } else {
            List<List<Long>> round = ties.get(random.nextInt(ties.size()));
            int tie = random.nextInt(round.size());
            boolean decided = random.nextInt(4) > 0;
            for (Long leg : round.get(tie)) {
                Match match = matches.findById(leg).orElseThrow();
                match.setFinished(decided);
                match.setStatus(decided ? MatchStatusNormalized.FINISHED : MatchStatusNormalized.SCHEDULED);
                match.setHomeScore(decided ? 1 : null);
                match.setAwayScore(decided ? 1 : null);
                // La ida puede ganarla cualquiera: decide la vuelta.
                match.setWinnerTeam(decided ? clubs.get(2 * tie + random.nextInt(2)) : null);
                points.evaluatePredictionsForMatch(matches.save(match));
            }
        }
        invalidation.invalidateCompetition(competition.getId());
    }

    private ScoringRuleSet rules() {
        ScoringRuleSet drawn = basicRules();
        if (kind == Kind.TENNIS || kind == Kind.SEASON) {
            drawn.setRoundOf16Points(random.nextInt(20));
            drawn.setQuarterFinalPoints(random.nextInt(30));
            drawn.setSemiFinalPoints(random.nextInt(40));
            drawn.setChampionPoints(random.nextInt(60));
            drawn.setStandingsZonePoints(random.nextInt(5));
        }
        return drawn;
    }

    private ScoringRuleSet basicRules() {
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
        if (kind == Kind.TENNIS && status == MatchStatusNormalized.FINISHED) {
            // Tres sets para quien gana; con lo mismo por los dos lados, uno se retira y pasa el otro.
            boolean retired = home == away;
            boolean homeWins = retired ? home % 2 == 0 : home > away;
            match.setWinnerTeam(homeWins ? match.getHomeTeam() : match.getAwayTeam());
            match.setHomeScore(retired ? home % 3 : homeWins ? 3 : home);
            match.setAwayScore(retired ? away % 3 : homeWins ? away : 3);
        } else if (kind == Kind.TENNIS) {
            // En juego no puntúa: si ya había acabado, antes se anula.
            postpone(match);
            match = matches.findById(match.getId()).orElseThrow();
            match.setHomeScore(home % 3);
            match.setAwayScore(away % 3);
        }
        match.setStatus(status);
        match.setFinished(status == MatchStatusNormalized.FINISHED);
        points.evaluatePredictionsForMatch(matches.save(match));
        invalidation.invalidateCompetition(match.getCompetition().getId());
    }

    private void postpone(Match match) {
        match.setHomeScore(null);
        match.setAwayScore(null);
        match.setWinnerTeam(null);
        match.setStatus(MatchStatusNormalized.POSTPONED);
        match.setFinished(false);
        points.clearMatchPoints(matches.save(match));
        invalidation.invalidateCompetition(match.getCompetition().getId());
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

    private int expectedTotal(Long predictionId, Map<Long, Match> now) {
        return switch (kind) {
            case NFL, NBA -> chosen.get(predictionId).entrySet().stream().mapToInt(entry -> {
                Match match = now.get(entry.getKey());
                if (match.getHomeScore() == null) return 0;
                int difference = match.getHomeScore() - match.getAwayScore();
                String winner = difference > 0 ? "1" : difference < 0 ? "2" : null;
                return entry.getValue().getPredictionSign().equals(winner) ? rules.getCorrectSignPoints() : 0;
            }).sum();
            case TENNIS -> chosen.get(predictionId).entrySet().stream().mapToInt(entry -> {
                Match match = now.get(entry.getKey());
                MatchPrediction pick = entry.getValue();
                if (!Boolean.TRUE.equals(match.getFinished())) return 0;
                boolean home = match.getWinnerTeam().getId().equals(match.getHomeTeam().getId());
                if (!pick.getPredictionSign().equals(home ? "1" : "2")) return 0;
                int round = switch (match.getRound()) {
                    case "qf" -> rules.getQuarterFinalPoints();
                    case "sf" -> rules.getSemiFinalPoints();
                    case "final" -> rules.getChampionPoints();
                    default -> rules.getRoundOf16Points();
                };
                return round + (Objects.equals(pick.getHomeScore(), match.getHomeScore())
                        && Objects.equals(pick.getAwayScore(), match.getAwayScore()) ? rules.getExactScorePoints() : 0);
            }).sum();
            case SEASON -> footballTotal(predictionId, now) + zonePoints(predictionId) + knockoutPoints(predictionId, now);
            default -> footballTotal(predictionId, now);
        };
    }

    private int zonePoints(Long predictionId) {
        Map<String, List<Long>> own = brackets.get(predictionId).getStandings().get("");
        List<Long> direct = own.get("direct");
        List<Long> playoff = own.get("playoff");
        int hits = 0;
        for (SeasonStanding row : standings.findByIdCompetitionId(competition.getId())) {
            Long team = row.getId().getTeamId();
            boolean right = row.getRank() <= 8 ? direct.contains(team) : row.getRank() <= 24 ? playoff.contains(team)
                    : playoff.size() == 16 && !direct.contains(team) && !playoff.contains(team);
            if (right) hits++;
        }
        return hits * rules.getStandingsZonePoints();
    }

    private int knockoutPoints(Long predictionId, Map<Long, Match> now) {
        int[] worth = {rules.getQuarterFinalPoints(), rules.getSemiFinalPoints(), rules.getChampionPoints()};
        int total = 0;
        for (int round = 0; round < ties.size(); round++) {
            for (int tie = 0; tie < ties.get(round).size(); tie++) {
                Match last = now.get(ties.get(round).get(tie).getLast());
                String pick = brackets.get(predictionId).getCustomRounds().get(round).get(tie);
                if (pick == null || last.getWinnerTeam() == null) continue;
                if (clubs.stream().filter(club -> club.getName().equals(pick)).findFirst().orElseThrow().getId()
                        .equals(last.getWinnerTeam().getId())) total += worth[round];
            }
        }
        return total;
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
        played.forEach(one -> matches.findByCompetitionId(one.getId()).forEach(match -> now.put(match.getId(), match)));
        for (ParticipantScoreDTO row : rows) {
            if (row.getId() == null) {
                assertThat(row.getTotal()).isZero();
                continue;
            }
            if (expected != null) assertThat(row.getTotal()).as("cálculo aparte").isEqualTo(expected.total(row.getId(), now));
            assertThat(logs.getOrDefault(row.getId(), List.of()).stream().mapToInt(ParticipantScoreDTO.LogEntry::getAmount).sum())
                    .as("suma del desglose").isEqualTo(row.getTotal());
            assertThat(matchdays.stream().mapToInt(day -> day.getPointsByPrediction().getOrDefault(row.getId(), 0)).sum())
                    .as("suma de las jornadas").isEqualTo(kind == Kind.SEASON ? row.getMatchPoints() : row.getTotal());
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
