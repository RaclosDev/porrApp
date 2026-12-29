package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.LeagueResponseDTO;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.dto.BoardDTO;
import app.porrapp.service.board.BoardLeagueService;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.league.LeagueSetupService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.prediction.CustomCompetitionService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.stubbing.Answer;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.util.AopTestUtils;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;

/**
 * La lista de ligas de una persona se guarda en caché: si otro móvil suyo la lee justo antes de confirmarse un
 * cambio, esa lista vieja no puede quedarse guardada.
 */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class LeagueListAfterCommitIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;
    @MockitoSpyBean private CustomCompetitionService customCompetitions;
    @MockitoSpyBean private LeagueMembershipService memberships;

    @Autowired private LeagueSetupService leagueSetup;
    @Autowired private LeagueService leagues;
    @Autowired private BoardLeagueService boards;
    @Autowired private UserAccountRepository users;

    @Test
    @DisplayName("Una liga recién creada sale en la lista aunque se leyera justo antes de confirmarla")
    void createdLeagueIsListed() {
        String owner = user("lista-crea@test.invalid");
        doAnswer(readingBeforeCommit(owner)).when(target(customCompetitions)).applyDefaultLock(any());

        League created = create(owner);

        assertThat(listOf(owner)).contains(created.getId());
    }

    @Test
    @DisplayName("Una liga a la que se entra sale en la lista aunque se leyera justo antes de confirmarlo")
    void joinedLeagueIsListed() {
        String member = user("lista-entra@test.invalid");
        League league = create(user("lista-entra-admin@test.invalid"));
        doAnswer(readingBeforeCommit(member)).when(target(memberships)).join(any(), eq(member));

        memberships.join(league.getId(), member);

        assertThat(listOf(member)).contains(league.getId());
    }

    @Test
    @DisplayName("Una liga de juegos de la que se sale deja la lista aunque se leyera justo antes de confirmarlo")
    void leftBoardLeagueIsNotListed() {
        String member = user("lista-sale@test.invalid");
        Long league = boards.create(user("lista-sale-admin@test.invalid"),
                new BoardDTO.CreateLeague("Juegos", List.of(), null)).id();
        memberships.join(league, member);
        assertThat(listOf(member)).contains(league);
        doAnswer(readingBeforeCommit(member)).when(target(memberships)).leave(any(), eq(member));

        boards.leave(member, league);

        assertThat(listOf(member)).doesNotContain(league);
    }

    /** Hace lo de siempre y, con la transacción aún sin confirmar, lee la lista desde otro hilo. */
    private Answer<Object> readingBeforeCommit(String email) {
        return invocation -> {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void beforeCommit(boolean readOnly) {
                    CompletableFuture.supplyAsync(() -> listOf(email)).join();
                }
            });
            return invocation.callRealMethod();
        };
    }

    /** El espía sin la caché ni la transacción por delante, para poder prepararlo. */
    private static <T> T target(T bean) {
        return AopTestUtils.getUltimateTargetObject(bean);
    }

    private League create(String owner) {
        return leagueSetup.create(NewLeague.custom("Liga " + owner, owner, "Torneo", PoolFormat.KNOCKOUTS_ONLY), null);
    }

    private List<Long> listOf(String email) {
        return leagues.getUserLeagueDTOs(email).stream().map(LeagueResponseDTO::getId).toList();
    }

    private String user(String email) {
        return users.save(UserAccount.builder().googleEmail(email).googleName(email.substring(0, 12))
                .participantName(email.substring(0, email.indexOf('@'))).build()).getGoogleEmail();
    }
}
