package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.KickedMemberDTO;
import app.porrapp.dto.UserDataExport;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.account.UserDataExportService;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.league.NewLeague;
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

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Expulsar cierra el paso a la persona sin cambiar el código, para que siga valiendo el QR ya repartido. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class LeagueBanIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueService leagueService;
    @Autowired private LeagueRepository leagues;
    @Autowired private LeagueMembershipService memberships;
    @Autowired private MembershipRepository members;
    @Autowired private UserDataExportService exports;
    @Autowired private UserAccountRepository users;

    private UserAccount admin;
    private UserAccount member;
    private League league;

    @BeforeEach
    void leagueWithAMember() {
        admin = user();
        member = user();
        league = leagueService.createLeague(NewLeague.custom("Peluquería", admin.getGoogleEmail(), "Torneo",
                PoolFormat.MATCH_DAY).withPichichi(false));
        memberships.join(league.getId(), member.getGoogleEmail());
    }

    @Test
    @DisplayName("El expulsado no vuelve a entrar hasta que lo dejan, y el código es el de siempre")
    void kickedCannotRejoin() {
        String code = leagues.findById(league.getId()).orElseThrow().getJoinCode();

        memberships.kick(league.getId(), member.getId(), admin.getGoogleEmail());

        assertThat(leagues.findById(league.getId()).orElseThrow().getJoinCode()).isEqualTo(code);
        assertThatThrownBy(() -> memberships.join(league.getId(), member.getGoogleEmail()))
                .isInstanceOf(BusinessException.class).hasMessageContaining("Te expulsaron");
        assertThat(members.countByLeagueId(league.getId())).isEqualTo(1);
        assertThat(memberships.kicked(league.getId(), admin.getGoogleEmail()))
                .extracting(KickedMemberDTO::userId).containsExactly(member.getId());
        assertThat(exports.export(member.getGoogleEmail()).bans())
                .extracting(UserDataExport.Ban::leagueId).containsExactly(league.getId());

        memberships.allowBack(league.getId(), member.getId(), admin.getGoogleEmail());
        memberships.allowBack(league.getId(), member.getId(), admin.getGoogleEmail());
        memberships.join(league.getId(), member.getGoogleEmail());
        assertThat(members.countByLeagueId(league.getId())).isEqualTo(2);
        assertThat(memberships.kicked(league.getId(), admin.getGoogleEmail())).isEmpty();
    }

    @Test
    @DisplayName("Quien se va por su cuenta puede volver, y solo quien administra ve a los expulsados")
    void leavingIsNotBeingKicked() {
        memberships.leave(league.getId(), member.getGoogleEmail());
        memberships.join(league.getId(), member.getGoogleEmail());
        assertThat(members.countByLeagueId(league.getId())).isEqualTo(2);
        assertThatThrownBy(() -> memberships.kicked(league.getId(), member.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
    }

    private UserAccount user() {
        String id = UUID.randomUUID().toString();
        return users.save(UserAccount.builder().googleEmail(id + "@test.invalid").participantName("P" + id.substring(0, 8))
                .build());
    }
}
