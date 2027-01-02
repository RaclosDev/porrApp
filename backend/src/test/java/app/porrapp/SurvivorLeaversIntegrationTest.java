package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchdayFixturePredictionDTO;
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
import app.porrapp.service.league.LeagueSummaryService;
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

/** Superviviente: salir de la liga, o ser expulsado, y volver a entrar no libra de las jornadas ya empezadas. */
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
    @Autowired private LeagueSummaryService summaries;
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
        // El equipo de la primera jornada, otra vez.
        jdbc.update("UPDATE matches SET home_team_id = (SELECT home_team_id FROM matches WHERE id = ?) WHERE id = ?",
                first, third);
        league = leagueSetupService.create(new NewLeague("Superviviente", admin.getGoogleEmail(), competition.getId(),
                PoolFormat.SURVIVOR, false, null, null), LeagueSetup.NONE);
        membershipService.join(league.getId(), player.getGoogleEmail());
        jdbc.update("UPDATE memberships SET joined_at = ? WHERE league_id = ?",
                Timestamp.from(tomorrow.minus(9, ChronoUnit.DAYS)), league.getId());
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
        start(first);
        start(firstOpen);

        membershipService.kick(league.getId(), player.getId(), admin.getGoogleEmail());
        membershipService.allowBack(league.getId(), player.getId(), admin.getGoogleEmail());
        membershipService.join(league.getId(), player.getGoogleEmail());

        assertOut("Jornada 1", true);
    }

    @Test
    @DisplayName("Sale con su equipo perdiendo: cuenta cómo acabe el partido, aunque luego se corrija")
    void leavingWhileLosing() {
        pick(first);
        start(first);
        score(first, 0, 2, false);

        leaveAndReturn();

        assertThat(status().eliminated()).isFalse();
        assertThat(fixture(first).getPredSign()).isEqualTo("1");
        assertThatThrownBy(() -> pick(firstOpen)).isInstanceOf(BusinessException.class).hasMessageContaining("ya está cerrada");
        assertThat(row().isEliminated()).isFalse();

        score(first, 3, 2, true);
        assertThat(status().eliminated()).isFalse();
        // Lo ganado antes de salir no se recupera.
        assertThat(status().survived()).isZero();
        assertThat(row().getTotal()).isZero();
        assertThat(fixture(first).getPointsAwarded()).isZero();

        score(first, 1, 2, true);
        assertOut("Jornada 1", false);
    }

    @Test
    @DisplayName("Sale con la jornada empezada y sin elegir: al volver aún puede elegir, y si gana le suma")
    void choosingAfterComingBackToAStartedRound() {
        start(first);
        leaveAndReturn();

        assertThat(status().eliminated()).isFalse();
        pick(firstOpen);
        start(firstOpen);
        score(firstOpen, 2, 0, true);

        assertThat(status().eliminated()).isFalse();
        assertThat(status().survived()).isEqualTo(1);
        assertThat(row().getTotal()).isEqualTo(1);
    }

    @Test
    @DisplayName("Sale con la jornada empezada y sin elegir: si al volver no elige, gasta la vida")
    void notChoosingAfterComingBackToAStartedRound() {
        start(first);
        leaveAndReturn();
        start(firstOpen);

        assertOut("Jornada 1", true);
    }

    @Test
    @DisplayName("Una jornada que se juega entera mientras está fuera no le cuenta")
    void roundsPlayedWhileAwayDoNotCount() {
        membershipService.leave(league.getId(), player.getGoogleEmail());
        start(first);
        start(firstOpen);
        membershipService.join(league.getId(), player.getGoogleEmail());

        assertThat(status().eliminated()).isFalse();
        pick(second);
    }

    @Test
    @DisplayName("Con dos vidas y una gastada vuelve con una, sin gastarla otra vez ni repetir equipo, y otra derrota lo elimina")
    void oneOfTwoLives() {
        rules(2, 0);
        lose(first);

        leaveAndReturn();

        assertThat(status().eliminated()).isFalse();
        assertThat(status().livesLeft()).isEqualTo(1);
        assertThat(status().picks()).singleElement().satisfies(pick -> assertThat(pick.result()).isEqualTo("LOST"));
        assertThatThrownBy(() -> pick(firstOpen)).isInstanceOf(BusinessException.class).hasMessageContaining("ya está cerrada");
        assertThatThrownBy(() -> pick(third)).isInstanceOf(BusinessException.class).hasMessageContaining("Ya elegiste a Uno");
        // En Inicio no falta nada: su elección de esta jornada está cerrada.
        assertThat(summaries.summaries(player.getGoogleEmail())).singleElement()
                .satisfies(summary -> assertThat(summary.pendingPredictions()).isZero());

        // Salir otra vez sin nada nuevo no gasta más.
        leaveAndReturn();
        assertThat(status().livesLeft()).isEqualTo(1);

        lose(second);
        assertThat(row().isEliminated()).isTrue();
        leaveAndReturn();
        assertOut("Jornada 2", false);
    }

    @Test
    @DisplayName("Antes de que empiece nada, salir y volver sigue siendo empezar de cero")
    void beforeAnythingStarts() {
        pick(first);

        leaveAndReturn();

        assertThat(jdbc.queryForObject("SELECT count(*) FROM survivor_left_picks WHERE league_id = ?", Integer.class,
                league.getId())).isZero();
        assertThat(status().picks()).isEmpty();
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
        start(second);
        score(second, 1, 1, true);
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
        assertThat(exports.export(player.getGoogleEmail()).survivorLeftRounds()).singleElement().satisfies(left -> {
            assertThat(left.round()).isEqualTo("Jornada 1");
            assertThat(left.matchId()).isEqualTo(first);
        });

        accounts.deleteAccount(player.getGoogleEmail());

        assertThat(jdbc.queryForObject("SELECT count(*) FROM survivor_left_picks WHERE user_id = ?", Integer.class,
                player.getId())).isZero();
    }

    private void assertOut(String round, boolean missed) {
        assertThat(status().eliminated()).isTrue();
        assertThat(status().eliminatedRound()).isEqualTo(round);
        assertThat(status().missed()).isEqualTo(missed);
        assertThat(status().livesLeft()).isZero();
        assertThat(row().isEliminated()).isTrue();
        assertThatThrownBy(() -> pick(third)).isInstanceOf(BusinessException.class)
                .hasMessageContaining("eliminado");
    }

    private void leaveAndReturn() {
        membershipService.leave(league.getId(), player.getGoogleEmail());
        membershipService.join(league.getId(), player.getGoogleEmail());
    }

    private void lose(Long match) {
        pick(match);
        start(match);
        score(match, 0, 2, true);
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

    /** El partido empezó hace una hora. */
    private void start(Long id) {
        jdbc.update("UPDATE matches SET match_date = ?, status = 'LIVE' WHERE id = ?",
                Timestamp.from(Instant.now().minus(1, ChronoUnit.HOURS)), id);
        invalidation.invalidateCompetition(competition.getId());
    }

    private void score(Long id, int home, int away, boolean finished) {
        Match match = matches.findById(id).orElseThrow();
        match.setHomeScore(home);
        match.setAwayScore(away);
        match.setFinished(finished);
        match.setStatus(finished ? MatchStatusNormalized.FINISHED : MatchStatusNormalized.LIVE);
        points.evaluatePredictionsForMatch(matches.save(match));
        invalidation.invalidateCompetition(competition.getId());
    }

    private MatchdayFixturePredictionDTO fixture(Long id) {
        return predictions.getMatchdayFixtures(player.getGoogleEmail(), league.getId(), "").stream()
                .filter(fixture -> id.equals(fixture.getMatchId())).findFirst().orElseThrow();
    }

    private UserAccount user() {
        String name = UUID.randomUUID().toString();
        return users.save(UserAccount.builder().googleEmail(name + "@test.invalid").googleName(name)
                .participantName(name).profileSetupCompleted(true).build());
    }
}
