package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.CustomMatchRequest;
import app.porrapp.dto.CustomResultRequest;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.LeagueClosure;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.league.LeagueSummaryService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.prediction.CustomCompetitionService;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;

/** Un resultado guardado mientras alguien abre «Mis ligas» no deja la clasificación de la liga con puntos viejos. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class LeaderboardFreshnessIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;
    @MockitoSpyBean private LeagueClosure leagueClosure;

    @Autowired private LeagueService leagueService;
    @Autowired private LeagueSummaryService summaries;
    @Autowired private LeaderboardService leaderboard;
    @Autowired private CustomCompetitionService custom;
    @Autowired private EditionRepository editions;
    @Autowired private PredictionRepository predictions;
    @Autowired private UserAccountRepository users;
    @Autowired private CacheManager caches;

    private UserAccount me;
    /** Cada liga con su única final. */
    private final Map<Long, Long> finals = new HashMap<>();

    @BeforeEach
    void twoLeagues() {
        String name = UUID.randomUUID().toString().substring(0, 8);
        me = users.save(UserAccount.builder().googleEmail(name + "@test.invalid").googleName(name)
                .participantName(name).build());
        finals.clear();
        for (int i = 0; i < 2; i++) {
            League league = leagueService.createLeague(NewLeague.custom("Copa " + i, me.getGoogleEmail(), "Copa " + i,
                    PoolFormat.KNOCKOUTS_ONLY));
            Long one = custom.addTeam(league.getId(), me.getGoogleEmail(), "Uno").getId();
            Long two = custom.addTeam(league.getId(), me.getGoogleEmail(), "Dos").getId();
            finals.put(league.getId(), custom.addMatch(league.getId(), me.getGoogleEmail(),
                    new CustomMatchRequest(one, two, null, "bracket-1")).id());
            PredictionDataDTO data = new PredictionDataDTO();
            data.setCustomRounds(List.of(List.of("Uno")));
            data.setChampion("Uno");
            Edition edition = editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow();
            predictions.save(Prediction.builder().user(me).edition(edition).predictionName(name).bracketData(data).build());
        }
    }

    @Test
    @DisplayName("Con el resumen a medias, el resultado que se guarda en otra de sus ligas se ve en la clasificación")
    void aResultSavedDuringTheSummaryIsNotLost() {
        finals.keySet().forEach(league -> assertThat(points(league)).isZero());
        // Lo primero que se mira tras la clasificación de la primera liga: ahí entra el resultado de la otra.
        AtomicBoolean saved = new AtomicBoolean();
        Long[] other = new Long[1];
        doAnswer(call -> {
            if (saved.compareAndSet(false, true)) {
                Long current = call.<Edition>getArgument(0).getLeague().getId();
                other[0] = finals.keySet().stream().filter(id -> !id.equals(current)).findFirst().orElseThrow();
                CompletableFuture.runAsync(() -> custom.setResult(other[0], finals.get(other[0]), me.getGoogleEmail(),
                        new CustomResultRequest(1, 0))).get(20, TimeUnit.SECONDS);
            }
            return call.callRealMethod();
        }).when(leagueClosure).isFinished(any(), any(), any());

        summaries.summaries(me.getGoogleEmail());

        assertThat(saved).isTrue();
        assertThat(points(other[0])).isPositive();
        assertThat(summaries.summaries(me.getGoogleEmail())).filteredOn(row -> row.groupId().equals(other[0]))
                .singleElement().satisfies(row -> assertThat(row.points()).isPositive());
    }

    @Test
    @DisplayName("Vaciar la clasificación mientras se calcula espera a que acabe: lo calculado antes no se queda")
    void anEvictionWaitsForTheCalculationInProgress() throws Exception {
        Cache cache = caches.getCache(ScoreInvalidationService.LEADERBOARD_CACHE);
        Long league = finals.keySet().iterator().next();
        cache.evict(league);
        CountDownLatch calculating = new CountDownLatch(1);
        CountDownLatch finish = new CountDownLatch(1);
        CompletableFuture<Object> old = CompletableFuture.supplyAsync(() -> cache.get(league, () -> {
            calculating.countDown();
            finish.await(20, TimeUnit.SECONDS);
            return List.of();
        }));
        assertThat(calculating.await(20, TimeUnit.SECONDS)).isTrue();
        Thread eviction = Thread.ofPlatform().start(() -> cache.evict(league));
        while (eviction.isAlive() && eviction.getState() != Thread.State.BLOCKED
                && eviction.getState() != Thread.State.WAITING) Thread.onSpinWait();
        finish.countDown();
        old.get(20, TimeUnit.SECONDS);
        eviction.join(20_000);

        assertThat(cache.get(league)).isNull();
    }

    private int points(Long league) {
        return leaderboard.getLeaderboard(league).stream().filter(row -> row.getId() != null)
                .mapToInt(ParticipantScoreDTO::getTotal).findFirst().orElseThrow();
    }
}
