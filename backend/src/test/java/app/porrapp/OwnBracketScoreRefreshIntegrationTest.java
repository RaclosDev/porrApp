package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.OwnBracketScoreRefresh;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Los puntos guardados con el cálculo de antes se ponen al día en todas las ligas de cuadro propio, y solo una vez. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class OwnBracketScoreRefreshIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private OwnBracketScoreRefresh refresh;
    @Autowired private LeaderboardService leaderboard;
    @Autowired private LeagueRepository leagues;
    @Autowired private EditionRepository editions;
    @Autowired private CompetitionRepository competitions;
    @Autowired private TeamRepository teams;
    @Autowired private MatchRepository matches;
    @Autowired private PredictionRepository predictions;
    @Autowired private UserAccountRepository users;

    /** Con {@code finalPlayed}, una liga terminada; sin él, en juego. {@code stored} son los puntos ya guardados. */
    private League league(boolean finalPlayed, Integer stored) {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        UserAccount user = users.save(UserAccount.builder().googleEmail(suffix + "@test.invalid").googleName(suffix)
                .participantName(suffix).build());
        League league = leagues.save(League.builder().name("Cuadro " + suffix).joinCode(suffix.toUpperCase())
                .adminUser(user).build());
        Competition competition = competitions.save(Competition.builder().name("Cuadro " + suffix)
                .formatType("CUSTOM").ownerLeague(league).build());
        List<Team> four = java.util.stream.Stream.of("A", "B", "C", "D")
                .map(name -> teams.save(Team.builder().name(name).competition(competition).build())).toList();
        Instant day = Instant.now().minusSeconds(86_400);
        match(competition, "bracket-1", four.get(0), four.get(1), day, true);
        match(competition, "bracket-1", four.get(2), four.get(3), day.plusSeconds(60), true);
        match(competition, "bracket-2", four.get(0), four.get(2), day.plusSeconds(120), finalPlayed);
        Edition edition = editions.save(Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).scoringRulesJson(ScoringRuleSet.defaults().toJson()).build());
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of("A", "C"), List.of("A")));
        data.setChampion("A");
        predictions.save(Prediction.builder().user(user).edition(edition).predictionName(suffix)
                .bracketData(data).totalPoints(stored).r1Points(0).r32Points(stored)
                .scoreCalculatedAt(stored == null ? null : day).build());
        return league;
    }

    private void match(Competition competition, String round, Team home, Team away, Instant date, boolean played) {
        matches.save(Match.builder().competition(competition).round(round).homeTeam(home).awayTeam(away).matchDate(date)
                .homeScore(played ? 2 : null).awayScore(played ? 0 : null).winnerTeam(played ? home : null)
                .finished(played).build());
    }

    private int total(League league) {
        List<ParticipantScoreDTO> rows = leaderboard.getLeaderboard(league.getId());
        ParticipantScoreDTO row = rows.stream().filter(item -> item.getId() != null).findFirst().orElseThrow();
        int detail = leaderboard.getLeaderboardLogs(league.getId(), LeaderboardService.fingerprint(rows)).get(row.getId())
                .stream().mapToInt(ParticipantScoreDTO.LogEntry::getAmount).sum();
        assertThat(detail).as("el desglose cuadra con el total").isEqualTo(row.getTotal());
        return row.getTotal();
    }

    @Test
    @DisplayName("Terminada, en juego y nueva: total y desglose cuadran, y repetirlo no cambia nada")
    void storedScoresCatchUpEverywhereAndOnlyOnce() {
        League finished = league(true, 110);
        League inPlay = league(false, 60);
        League fresh = league(true, null);

        refresh.onStart();

        assertThat(total(finished)).isEqualTo(60 + 50 + 30);
        assertThat(total(inPlay)).isEqualTo(60);
        assertThat(total(fresh)).isEqualTo(60 + 50 + 30);
        List<Prediction> settled = predictions.findByEditionId(editions.findByLeagueId(finished.getId()).getFirst().getId());
        long version = settled.getFirst().getScoreVersion();

        refresh.afterDeploy();

        assertThat(predictions.findById(settled.getFirst().getId()).orElseThrow().getScoreVersion()).isEqualTo(version);
        assertThat(total(finished)).isEqualTo(140);
    }
}
