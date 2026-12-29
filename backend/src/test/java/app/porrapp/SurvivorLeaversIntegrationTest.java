package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.SurvivorStatusDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.service.account.AccountDeletionService;
import app.porrapp.service.account.UserDataExportService;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.LeagueScoringService;
import app.porrapp.service.league.LeagueSetup;
import app.porrapp.service.league.LeagueSetupService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.MatchPointsService;
import app.porrapp.service.prediction.MatchPredictionService;
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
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

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Superviviente: salir de la liga, o ser expulsado, y volver a entrar no devuelve las vidas gastadas. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class SurvivorLeaversIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueSetupService leagueSetupService;
    @Autowired private LeagueMembershipService membershipService;
    @Autowired private LeagueScoringService scoring;
    @Autowired private AccountDeletionService accounts;
    @Autowired private UserDataExportService exports;
    @Autowired private MatchPredictionService predictions;
    @Autowired private LeaderboardService leaderboard;
    @Autowired private UserAccountRepository users;
    @Autowired private CompetitionRepository competitions;
    @Autowired private TeamRepository teams;
    @Autowired private MatchRepository matches;
    @Autowired private MatchPointsService points;
    @Autowired private ScoreInvalidationService invalidation;
    @Autowired private JdbcTemplate jdbc;

    private final Instant tomorrow = Instant.now().plus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
    private UserAccount admin;
    private UserAccount player;
    private Competition competition;
    private League league;
    private Long first;
    private Long firstOpen;
    private Long second;
    private Long third;

    @BeforeEach
    void season() {
        admin = user();
        player = user();
        competition = competitions.save(Competition.builder().name("Superviviente " + UUID.randomUUID())
                .externalId("sup." + UUID.randomUUID()).build());
        first = match("Uno", "Dos", "Jornada 1", 0);
        firstOpen = match("Tres", "Cuatro", "Jornada 1", 1);
        second = match("Cinco", "Seis", "Jornada 2", 7);
        third = match("Siete", "Ocho", "Jornada 3", 14);
        league = leagueSetupService.create(new NewLeague("Superviviente", admin.getGoogleEmail(), competition.getId(),
                PoolFormat.SURVIVOR, false, null, null), LeagueSetup.NONE);
        membershipService.join(league.getId(), player.getGoogleEmail());
    }

    @Test
    @DisplayName("Eliminado, sale y vuelve: sigue eliminado, en la misma jornada, y no puede elegir")
    void leavingAndComingBackOut() {
        lose(first);

        leaveAndReturn();

        assertOut("Jornada 1", false);
    }

    @Test
    @DisplayName("Eliminado por no elegir, expulsado y de vuelta: igual")
    void kickedAndBackOut() {
        jdbc.update("UPDATE memberships SET joined_at = ? WHERE league_id = ?",
                Timestamp.from(tomorrow.minus(9, ChronoUnit.DAYS)), league.getId());
        jdbc.update("UPDATE matches SET match_date = ? WHERE id IN (?, ?)",
                Timestamp.from(tomorrow.minus(3, ChronoUnit.DAYS)), first, firstOpen);

        membershipService.kick(league.getId(), player.getId(), admin.getGoogleEmail());
        membershipService.join(league.getId(), player.getGoogleEmail());

        assertOut("Jornada 1", true);
    }

    @Test
    @DisplayName("Con dos vidas y una gastada vuelve con una; esa jornada no la gasta otra vez, y otra derrota lo elimina")
    void oneOfTwoLives() {
        rules(2, 0);
        lose(first);

        leaveAndReturn();

        assertThat(status().eliminated()).isFalse();
        assertThat(status().livesLeft()).isEqualTo(1);
        assertThatThrownBy(() -> pick(firstOpen)).isInstanceOf(BusinessException.class)
                .hasMessageContaining("Ya perdiste una vida en esta jornada");
        assertThat(predictions.getMatchdayFixtures(player.getGoogleEmail(), league.getId(), "Jornada 1"))
                .allSatisfy(fixture -> assertThat(fixture.isLocked()).isTrue());
        assertThat(predictions.getMatchdayFixtures(admin.getGoogleEmail(), league.getId(), "Jornada 1"))
                .anySatisfy(fixture -> assertThat(fixture.isLocked()).isFalse());

        // Salir otra vez sin nada nuevo no gasta más.
        leaveAndReturn();
        assertThat(status().livesLeft()).isEqualTo(1);

        lose(second);
        assertThat(row().isEliminated()).isTrue();
        leaveAndReturn();
        assertOut("Jornada 2", false);
    }

    @Test
    @DisplayName("Sin vidas gastadas, salir y volver sigue siendo empezar de cero")
    void aliveStartsAfresh() {
        pick(first);
        result(first, 2, 0);

        leaveAndReturn();

        assertThat(status().eliminated()).isFalse();
        assertThat(status().livesLeft()).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM survivor_spent_lives WHERE league_id = ?", Integer.class,
                league.getId())).isZero();
        pick(firstOpen);
        assertThat(status().picks()).hasSize(1);
    }

    @Test
    @DisplayName("Si el administrador cambia las vidas o la regla del empate, lo guardado se cuenta con las nuevas")
    void changingTheRules() {
        lose(first);
        leaveAndReturn();

        rules(3, 0);
        assertThat(status().livesLeft()).isEqualTo(2);
        assertThat(row().isEliminated()).isFalse();
        pick(second);
        result(second, 1, 1);
        assertThat(status().livesLeft()).isEqualTo(1);
        leaveAndReturn();
        assertThat(status().livesLeft()).isEqualTo(1);

        rules(3, 1);
        assertThat(status().livesLeft()).isEqualTo(2);
        rules(2, 0);
        assertOut("Jornada 2", false);
        rules(1, 0);
        assertOut("Jornada 1", false);
    }

    @Test
    @DisplayName("Lo guardado sale en la copia de datos y se borra con la cuenta")
    void accountData() {
        lose(first);
        membershipService.leave(league.getId(), player.getGoogleEmail());
        assertThat(exports.export(player.getGoogleEmail()).survivorSpentRounds()).singleElement()
                .satisfies(spent -> assertThat(spent.round()).isEqualTo("Jornada 1"));

        accounts.deleteAccount(player.getGoogleEmail());

        assertThat(jdbc.queryForObject("SELECT count(*) FROM survivor_spent_lives WHERE user_id = ?", Integer.class,
                player.getId())).isZero();
    }

    private void assertOut(String round, boolean missed) {
        assertThat(status().eliminated()).isTrue();
        assertThat(status().eliminatedRound()).isEqualTo(round);
        assertThat(status().missed()).isEqualTo(missed);
        assertThat(status().livesLeft()).isZero();
        assertThat(row().isEliminated()).isTrue();
        assertThatThrownBy(() -> pick(third)).isInstanceOf(BusinessException.class).hasMessageContaining("eliminado");
    }

    private void leaveAndReturn() {
        membershipService.leave(league.getId(), player.getGoogleEmail());
        membershipService.join(league.getId(), player.getGoogleEmail());
    }

    private void lose(Long match) {
        pick(match);
        result(match, 0, 2);
    }

    private void pick(Long match) {
        predictions.saveMatchdayPredictions(player.getGoogleEmail(), league.getId(),
                List.of(MatchPredictionItemDTO.builder().matchId(match).sign("1").build()));
    }

    private SurvivorStatusDTO status() {
        return predictions.getSurvivorStatus(player.getGoogleEmail(), league.getId());
    }

    private ParticipantScoreDTO row() {
        return leaderboard.getLeaderboard(league.getId()).stream()
                .filter(score -> player.getId().equals(score.getUserId())).findFirst().orElseThrow();
    }

    private void rules(int lives, int drawSurvives) {
        scoring.updateScoring(league.getId(), ScoringRuleSet.builder().survivorLives(lives)
                .survivorDrawSurvives(drawSurvives).build(), admin.getGoogleEmail());
    }

    private Long match(String home, String away, String round, int days) {
        return matches.save(Match.builder().competition(competition).homeTeam(teams.save(Team.builder().name(home).build()))
                .awayTeam(teams.save(Team.builder().name(away).build())).round(round)
                .matchDate(tomorrow.plus(days, ChronoUnit.DAYS)).finished(false)
                .status(MatchStatusNormalized.SCHEDULED).build()).getId();
    }

    private void result(Long id, int home, int away) {
        Match match = matches.findById(id).orElseThrow();
        match.setHomeScore(home);
        match.setAwayScore(away);
        match.setFinished(true);
        match.setStatus(MatchStatusNormalized.FINISHED);
        points.evaluatePredictionsForMatch(matches.save(match));
        invalidation.invalidateCompetition(competition.getId());
    }

    private UserAccount user() {
        String name = UUID.randomUUID().toString();
        return users.save(UserAccount.builder().googleEmail(name + "@test.invalid").googleName(name)
                .participantName(name).profileSetupCompleted(true).build());
    }
}
