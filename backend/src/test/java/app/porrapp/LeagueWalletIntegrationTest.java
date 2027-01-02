package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.CashMoveRequest;
import app.porrapp.dto.LeaguePrizesConfig;
import app.porrapp.dto.LeaguePrizesResponse;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.account.AccountDeletionService;
import app.porrapp.service.account.UserDataExportService;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.LeaguePrizesService;
import app.porrapp.service.league.LeagueSetup;
import app.porrapp.service.league.LeagueSetupService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** Ligas que se pagan por jornadas: el saldo de cada persona y quién lo puede tocar. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class LeagueWalletIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueSetupService setup;
    @Autowired private LeagueRepository leagues;
    @Autowired private LeagueMembershipService memberships;
    @Autowired private AccountDeletionService accounts;
    @Autowired private UserDataExportService exports;
    @Autowired private LeaderboardService leaderboard;
    @Autowired private LeaguePrizesService prizes;
    @Autowired private UserAccountRepository users;

    private UserAccount admin;
    private UserAccount member;
    private League league;

    @BeforeEach
    void byRound() {
        admin = user();
        member = user();
        league = create(PoolFormat.MATCH_DAY);
        memberships.join(league.getId(), member.getGoogleEmail());
    }

    @Test
    @DisplayName("Crear la liga por jornadas la deja con sus premios, con cuota y sin nadie pendiente de pago")
    void creation() {
        LeaguePrizesResponse saved = prizes.get(league.getId(), member.getGoogleEmail());
        assertThat(saved.config()).isEqualTo(LeaguePrizesConfig.byRound(100));
        assertThat(saved.moves()).isEmpty();
        League stored = leagues.findById(league.getId()).orElseThrow();
        assertThat(stored.isEntryFee()).isTrue();
        assertThat(stored.isRoundPayments()).isTrue();
        assertThat(leaderboard.getLeaderboard(league.getId())).noneMatch(ParticipantScoreDTO::isPending);
        assertThatThrownBy(() -> create(PoolFormat.KNOCKOUTS_ONLY)).isInstanceOf(BusinessException.class);
    }

    @Test
    @DisplayName("Quien administra apunta cobros y pagos; repetir el envío no los duplica y se pueden quitar")
    void moves() {
        UUID request = UUID.randomUUID();
        move(500, request);
        move(500, request);
        LeaguePrizesResponse saved = move(-200, UUID.randomUUID());
        assertThat(saved.moves()).extracting(LeaguePrizesResponse.CashMove::key, LeaguePrizesResponse.CashMove::cents)
                .containsExactly(tuple(key(member), 500), tuple(key(member), -200));
        Long paid = saved.moves().getLast().id();
        assertThat(prizes.removeMove(league.getId(), paid, admin.getGoogleEmail()).moves()).hasSize(1);
        assertThat(prizes.removeMove(league.getId(), paid, admin.getGoogleEmail()).moves()).hasSize(1);
    }

    @Test
    @DisplayName("Ni un miembro apunta dinero, ni se apunta a quien no está, ni se quita el de otra liga")
    void onlyTheAdmin() {
        Long id = move(500, UUID.randomUUID()).moves().getFirst().id();
        assertThatThrownBy(() -> prizes.addMove(league.getId(),
                new CashMoveRequest(key(member), 500, UUID.randomUUID()), member.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> prizes.removeMove(league.getId(), id, member.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> prizes.addMove(league.getId(),
                new CashMoveRequest(key(user()), 500, UUID.randomUUID()), admin.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
        League other = create(PoolFormat.MATCH_DAY);
        prizes.removeMove(other.getId(), id, admin.getGoogleEmail());
        assertThat(prizes.get(league.getId(), admin.getGoogleEmail()).moves()).hasSize(1);
    }

    @Test
    @DisplayName("Una web de antes no puede quitar el saldo; la de ahora, sí, y los apuntes se conservan")
    void oldWeb() {
        move(500, UUID.randomUUID());
        LeaguePrizesConfig noWallet = new LeaguePrizesConfig(500, 5, null, null, 100, List.of(100), null, null);
        assertThatThrownBy(() -> prizes.save(league.getId(), noWallet, null, false, admin.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
        LeaguePrizesResponse saved = prizes.save(league.getId(), noWallet, null, true, admin.getGoogleEmail());
        assertThat(saved.config().wallet()).isNull();
        assertThat(saved.moves()).hasSize(1);
        assertThat(leagues.findById(league.getId()).orElseThrow().isRoundPayments()).isFalse();
    }

    @Test
    @DisplayName("Quien se va con dinero en su saldo sigue saliendo; al borrar su cuenta, sin nombre ni clave suya")
    void leaving() {
        move(500, UUID.randomUUID());
        assertThat(exports.export(member.getGoogleEmail()).cashMoves()).singleElement()
                .satisfies(move -> assertThat(move.cents()).isEqualTo(500));
        memberships.leave(league.getId(), member.getGoogleEmail());
        assertThat(prizes.get(league.getId(), admin.getGoogleEmail()).leavers()).singleElement()
                .satisfies(leaver -> assertThat(leaver.key()).isEqualTo(key(member)));

        accounts.deleteAccount(member.getGoogleEmail());
        LeaguePrizesResponse after = prizes.get(league.getId(), admin.getGoogleEmail());
        assertThat(after.leavers()).singleElement()
                .satisfies(leaver -> assertThat(leaver.name()).isEqualTo("Cuenta borrada"));
        assertThat(after.moves()).singleElement().satisfies(move ->
                assertThat(move.key()).isEqualTo(after.leavers().getFirst().key()).isNotEqualTo(key(member)));
    }

    private LeaguePrizesResponse move(int cents, UUID request) {
        return prizes.addMove(league.getId(), new CashMoveRequest(key(member), cents, request), admin.getGoogleEmail());
    }

    private League create(PoolFormat format) {
        return setup.create(NewLeague.custom("Propia", admin.getGoogleEmail(), "Torneo", format),
                new LeagueSetup(null, true, null, null, null, null, null, 100));
    }

    private static String key(UserAccount user) {
        return "u" + user.getId();
    }

    private UserAccount user() {
        String email = UUID.randomUUID() + "@example.com";
        return users.save(UserAccount.builder().googleEmail(email).participantName(email.substring(0, 8)).build());
    }
}
