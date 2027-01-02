package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.CustomMatchRequest;
import app.porrapp.dto.CustomResultRequest;
import app.porrapp.dto.LeaguePrizesConfig;
import app.porrapp.dto.LeaguePrizesResponse;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchdayPointsDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.account.AccountDeletionService;
import app.porrapp.service.account.UserDataExportService;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.LeaguePrizesService;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.prediction.CustomCompetitionService;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.MatchPredictionService;
import app.porrapp.service.prediction.MatchdayBreakdownService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Quien se va de una liga con premios, por la puerta que sea, no cambia los pagos que ya habían acabado. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class LeaguePrizeLeaversIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueService leagueService;
    @Autowired private LeagueMembershipService membershipService;
    @Autowired private AccountDeletionService accounts;
    @Autowired private UserDataExportService exports;
    @Autowired private CustomCompetitionService custom;
    @Autowired private MatchPredictionService matchPredictionService;
    @Autowired private LeaderboardService leaderboard;
    @Autowired private MatchdayBreakdownService breakdown;
    @Autowired private LeaguePrizesService prizes;
    @Autowired private MatchRepository matches;
    @Autowired private UserAccountRepository users;
    @Autowired private JdbcTemplate jdbc;

    private final Instant tomorrow = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
    private UserAccount admin;
    private UserAccount winner;
    private UserAccount other;
    private League league;
    private Long first;
    private Long second;

    /** Dos jornadas: la primera acabada, con {@code winner} por delante, y la segunda por jugar. */
    @BeforeEach
    void season() {
        admin = user();
        winner = user();
        other = user();
        league = leagueService.createLeague(
                NewLeague.custom("Propia", admin.getGoogleEmail(), "Torneo", PoolFormat.MATCH_DAY));
        membershipService.join(league.getId(), winner.getGoogleEmail());
        membershipService.join(league.getId(), other.getGoogleEmail());
        first = match("Uno", "Dos", "Jornada 1");
        second = match("Tres", "Cuatro", "Jornada 2");
        predict(admin, "2");
        predict(winner, "1");
        predict(other, "X");
        custom.setResult(league.getId(), first, admin.getGoogleEmail(), new CustomResultRequest(2, 0));
        savePrizes(Map.of());
    }

    @Test
    @DisplayName("Al salir de la liga, los pagos acabados se quedan como estaban y sigue sin salir en el ranking")
    void leaving() {
        var before = played("Jornada 1");
        assertThat(before).hasSize(3);
        assertThat(before.getFirst()).startsWith("u" + winner.getId() + ":").doesNotEndWith(":0");

        membershipService.leave(league.getId(), winner.getGoogleEmail());

        assertThat(played("Jornada 1")).isEqualTo(before);
        assertThat(leaver().name()).isEqualTo(winner.getParticipantName());
        // La jornada por jugar no cuenta para quien se va, y la liga no ha terminado.
        assertThat(leaver().points()).containsOnlyKeys("Jornada 1");
        assertThat(leaderboard.getLeaderboard(league.getId())).extracting(ParticipantScoreDTO::getUserId)
                .containsExactlyInAnyOrder(admin.getId(), other.getId());
        assertThat(exports.export(winner.getGoogleEmail()).leftLeagues()).singleElement()
                .satisfies(left -> assertThat(left.leagueId()).isEqualTo(league.getId()));
    }

    @Test
    @DisplayName("Al expulsar a alguien, también, y guardar los premios después no lo pierde")
    void beingKicked() {
        var before = played("Jornada 1");

        membershipService.kick(league.getId(), winner.getId(), admin.getGoogleEmail());

        assertThat(played("Jornada 1")).isEqualTo(before);
        assertThat(savePrizes(Map.of()).leavers()).containsExactly(leaver());
    }

    @Test
    @DisplayName("Al borrar la cuenta, los pagos no cambian y no queda nada que lleve a ella")
    void deletingTheAccount() {
        savePrizes(Map.of("Jornada 1", List.of("u" + winner.getId(), "u" + other.getId())));
        List<Integer> before = pointsOnly(played("Jornada 1"));

        accounts.deleteAccount(winner.getGoogleEmail());

        assertThat(pointsOnly(played("Jornada 1"))).isEqualTo(before);
        assertNoTraceOfWinner();
        assertThat(leaver().name()).isEqualTo("Cuenta borrada");
        // Quien no ponía dinero sigue sin ponerlo.
        assertThat(prizes.get(league.getId(), admin.getGoogleEmail()).config().excluded())
                .isEqualTo(Map.of("Jornada 1", List.of(leaver().key(), "u" + other.getId())));
    }

    @Test
    @DisplayName("Quien se fue, volvió y borra la cuenta sigue siendo uno solo, sin rastro")
    void deletingTheAccountAfterComingBack() {
        membershipService.leave(league.getId(), winner.getGoogleEmail());
        membershipService.join(league.getId(), winner.getGoogleEmail());

        accounts.deleteAccount(winner.getGoogleEmail());

        var leavers = prizes.get(league.getId(), admin.getGoogleEmail()).leavers();
        assertThat(leavers).hasSize(2);
        assertThat(leavers).extracting(LeaguePrizesResponse.Leaver::key).containsOnly(leavers.getFirst().key());
        assertNoTraceOfWinner();
    }

    @Test
    @DisplayName("No se guarda nada en una liga sin premios ni de quien no tiene pagada la cuota")
    void nothingIsKeptWithoutNeed() {
        leagueService.updateLeague(league.getId(), league.getName(), null, true, admin.getGoogleEmail());
        membershipService.leave(league.getId(), other.getGoogleEmail());
        prizes.remove(league.getId(), admin.getGoogleEmail());
        membershipService.setPayment(league.getId(), winner.getId(), admin.getGoogleEmail(), "PAID");
        membershipService.leave(league.getId(), winner.getGoogleEmail());

        savePrizes(Map.of());
        assertThat(prizes.get(league.getId(), admin.getGoogleEmail()).leavers()).isEmpty();
    }

    @Test
    @DisplayName("Un aplazado sin fecha cierra su jornada y al ponérsela la reabre; las demás y quien se fue, igual")
    void aPostponedMatchReopensOnlyItsRound() {
        status(second, MatchStatusNormalized.POSTPONED);
        assertThat(finishedRounds()).containsExactly("Jornada 1", "Jornada 2");
        membershipService.leave(league.getId(), winner.getGoogleEmail());
        var left = leaver();
        assertThat(left.points()).containsOnlyKeys("Jornada 1", "Jornada 2");
        var before = played("Jornada 1");

        status(second, MatchStatusNormalized.SCHEDULED);

        assertThat(finishedRounds()).containsExactly("Jornada 1");
        assertThat(played("Jornada 1")).isEqualTo(before);
        assertThat(leaver()).isEqualTo(left);
    }

    /** Quién jugó esa jornada y con cuántos puntos, de más a menos: los de la liga y quien se fue. */
    private List<String> played(String round) {
        MatchdayPointsDTO matchday = breakdown.getMatchdayBreakdown(league.getId()).stream()
                .filter(one -> one.getLabel().equals(round)).findFirst().orElseThrow();
        assertThat(matchday.isFinished()).isTrue();
        List<String> rows = new ArrayList<>();
        for (ParticipantScoreDTO row : leaderboard.getLeaderboard(league.getId())) {
            rows.add("u" + row.getUserId() + ":" + matchday.getPointsByPrediction().getOrDefault(row.getId(), 0));
        }
        prizes.get(league.getId(), admin.getGoogleEmail()).leavers()
                .forEach(left -> rows.add(left.key() + ":" + left.points().get(round)));
        rows.sort(java.util.Comparator.comparingInt((String row) -> points(row)).reversed()
                .thenComparing(java.util.Comparator.naturalOrder()));
        return rows;
    }

    private static int points(String row) {
        return Integer.parseInt(row.substring(row.indexOf(':') + 1));
    }

    private static List<Integer> pointsOnly(List<String> rows) {
        return rows.stream().map(LeaguePrizeLeaversIntegrationTest::points).toList();
    }

    private List<String> finishedRounds() {
        return breakdown.getMatchdayBreakdown(league.getId()).stream().filter(MatchdayPointsDTO::isFinished)
                .map(MatchdayPointsDTO::getLabel).toList();
    }

    private LeaguePrizesResponse.Leaver leaver() {
        var leavers = prizes.get(league.getId(), admin.getGoogleEmail()).leavers();
        assertThat(leavers).hasSize(1);
        return leavers.getFirst();
    }

    private void assertNoTraceOfWinner() {
        List<String> rows = jdbc.queryForList("SELECT to_jsonb(l)::text FROM league_prize_leavers l WHERE league_id = ?"
                + " UNION ALL SELECT config_json FROM league_prizes WHERE league_id = ?", String.class,
                league.getId(), league.getId());
        assertThat(rows).isNotEmpty().allSatisfy(row -> assertThat(row)
                .doesNotContain(winner.getParticipantName(), winner.getGoogleEmail(), "\"u" + winner.getId() + "\""));
        assertThat(users.findById(winner.getId())).isEmpty();
    }

    private LeaguePrizesResponse savePrizes(Map<String, List<String>> excluded) {
        return prizes.save(league.getId(), new LeaguePrizesConfig(500, 1, null, null, 100, List.of(100), excluded, null),
                null, false, admin.getGoogleEmail());
    }

    private void status(Long matchId, MatchStatusNormalized status) {
        Match match = matches.findById(matchId).orElseThrow();
        match.setStatus(status);
        matches.save(match);
    }

    private Long match(String home, String away, String round) {
        String email = admin.getGoogleEmail();
        return custom.addMatch(league.getId(), email, new CustomMatchRequest(
                custom.addTeam(league.getId(), email, home).getId(), custom.addTeam(league.getId(), email, away).getId(),
                app.porrapp.util.AppTime.fromLocal(LocalDateTime.ofInstant(tomorrow, AppTime.ZONE)), round)).id();
    }

    private void predict(UserAccount user, String sign) {
        matchPredictionService.saveMatchdayPredictions(user.getGoogleEmail(), league.getId(),
                List.of(MatchPredictionItemDTO.builder().matchId(first).sign(sign).build()));
    }

    private UserAccount user() {
        String name = UUID.randomUUID().toString();
        return users.save(UserAccount.builder().googleEmail(name + "@test.invalid").googleName(name)
                .participantName(name).profileSetupCompleted(true).build());
    }
}
