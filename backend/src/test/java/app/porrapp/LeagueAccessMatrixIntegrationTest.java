package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.config.JwtUtil;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Matriz de acceso a una liga privada con la aplicación entera y Postgres real: cada lectura y cada
 * escritura de la liga se prueba sin sesión, con un usuario ajeno a la liga y con un miembro que no es
 * administrador. Un endpoint nuevo que se olvide de comprobar la pertenencia debe romper este test.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=access-matrix-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class LeagueAccessMatrixIntegrationTest {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:18-alpine")
            .withTmpFs(java.util.Map.of("/var/lib/postgresql", "rw"))
            .withCommand("postgres", "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off");

    private static final HttpClient HTTP = HttpClient.newHttpClient();

    /** Unos premios válidos: 5 € cada 5 jornadas, todo al ganador de cada jornada. */
    private static final String PRIZES = "{\"feeCents\":500,\"roundsPerPayment\":5,\"fromRound\":\"Jornada 10\","
            + "\"roundPercent\":100,\"shares\":[100],\"excluded\":{\"Jornada 10\":[\"u7\"]}}";

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueService leagueService;
    @Autowired private LeagueMembershipService membershipService;
    @Autowired private UserAccountRepository users;
    @Autowired private JwtUtil jwtUtil;
    @Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;

    @LocalServerPort private int port;

    private long leagueId;
    private long adminId;
    private String memberToken;
    private String outsiderToken;

    @BeforeAll
    void createPrivateLeague() {
        UserAccount admin = user("admin-matrix@test.invalid", "Admin");
        UserAccount member = user("member-matrix@test.invalid", "Miembro");
        UserAccount outsider = user("outsider-matrix@test.invalid", "Ajeno");
        League league = leagueService.createLeague(NewLeague.custom("Liga privada", admin.getGoogleEmail(),
                "Torneo de prueba", PoolFormat.MATCH_DAY).withPichichi(false));
        membershipService.join(league.getId(), member.getGoogleEmail());

        leagueId = league.getId();
        adminId = admin.getId();
        memberToken = jwtUtil.generateAccessToken(member.getId(), member.getGoogleEmail());
        outsiderToken = jwtUtil.generateAccessToken(outsider.getId(), outsider.getGoogleEmail());
    }

    /** Lecturas con datos de la liga: solo para sus miembros. */
    private List<String> memberReads() {
        return List.of(
                "/api/groups/" + leagueId + "/members",
                "/api/groups/" + leagueId + "/scoring",
                "/api/groups/" + leagueId + "/prizes",
                "/api/groups/" + leagueId + "/competition/teams",
                "/api/groups/" + leagueId + "/competition/matches",
                "/api/groups/" + leagueId + "/competition/standings",
                "/api/groups/" + leagueId + "/competition/lock-state",
                "/api/leaderboard?groupId=" + leagueId,
                "/api/leaderboard/logs?groupId=" + leagueId,
                "/api/leaderboard/matchdays?groupId=" + leagueId,
                "/api/predictions?groupId=" + leagueId,
                "/api/predictions/matchday?groupId=" + leagueId,
                "/api/predictions/matchday/copy?round=Jornada%201&groupId=" + leagueId,
                "/api/predictions/matchday/stats?groupId=" + leagueId);
    }

    /** Cambios que solo puede hacer el administrador de la liga. */
    private List<HttpRequest.Builder> adminWrites() {
        String base = "/api/groups/" + leagueId;
        String json = "application/json";
        return List.of(
                request(base).PUT(HttpRequest.BodyPublishers.ofString("{\"name\":\"Cambiada\"}")).header("Content-Type", json),
                request(base).DELETE(),
                request(base + "/regenerate-code").POST(HttpRequest.BodyPublishers.noBody()),
                request(base + "/repeat").POST(HttpRequest.BodyPublishers.noBody()),
                request(base + "/scoring").PUT(HttpRequest.BodyPublishers.ofString("{}")).header("Content-Type", json),
                request(base + "/prizes").PUT(HttpRequest.BodyPublishers.ofString(PRIZES)).header("Content-Type", json),
                request(base + "/prizes").DELETE(),
                request(base + "/members/" + adminId).DELETE(),
                request(base + "/kicked/" + adminId).DELETE(),
                request(base + "/members/" + adminId + "/payment")
                        .PUT(HttpRequest.BodyPublishers.ofString("{\"status\":\"PAID\"}")).header("Content-Type", json),
                request(base + "/members/" + adminId + "/admin").PUT(HttpRequest.BodyPublishers.noBody()),
                request(base + "/image").DELETE());
    }

    @Test
    void anonymousVisitorsCannotReadPrivateLeagueData() throws Exception {
        List<String> leaks = new ArrayList<>();
        for (String path : memberReads()) {
            int status = send(request(path).GET(), null).statusCode();
            if (status < 400) leaks.add(path + " → " + status);
        }
        assertThat(leaks).as("lecturas abiertas sin sesión").isEmpty();
    }

    @Test
    void usersOutsideTheLeagueCannotReadItsData() throws Exception {
        List<String> leaks = new ArrayList<>();
        for (String path : memberReads()) {
            HttpResponse<String> response = send(request(path).GET(), outsiderToken);
            if (response.statusCode() < 400) leaks.add(path + " → " + response.statusCode() + " " + response.body());
        }
        assertThat(leaks).as("lecturas abiertas a un usuario ajeno a la liga").isEmpty();
    }

    @Test
    void membersCanReadTheirLeague() throws Exception {
        List<String> failures = new ArrayList<>();
        for (String path : memberReads()) {
            int status = send(request(path).GET(), memberToken).statusCode();
            if (status != 200) failures.add(path + " → " + status);
        }
        assertThat(failures).as("lecturas que fallan a un miembro").isEmpty();
    }

    @Test
    void onlyTheAdminCanChangeTheLeague() throws Exception {
        List<String> allowed = new ArrayList<>();
        for (String token : List.of(outsiderToken, memberToken)) {
            for (HttpRequest.Builder write : adminWrites()) {
                HttpRequest built = write.build();
                int status = send(write, token).statusCode();
                if (status < 400) allowed.add(built.method() + " " + built.uri().getPath() + " → " + status);
            }
        }
        assertThat(allowed).as("cambios permitidos a quien no administra la liga").isEmpty();
    }

    @Test
    void theAdminSetsChangesAndRemovesThePrizes() throws Exception {
        String path = "/api/groups/" + leagueId + "/prizes";
        String admin = jwtUtil.generateAccessToken(adminId, "admin-matrix@test.invalid");
        assertThat(send(request(path).PUT(HttpRequest.BodyPublishers.ofString(PRIZES))
                .header("Content-Type", "application/json"), admin).statusCode()).isEqualTo(200);
        assertThat(send(request(path).GET(), memberToken).body())
                .contains("\"feeCents\":500", "\"fromRound\":\"Jornada 10\"", "\"u7\"")
                .doesNotContain("sharesComplete");

        for (String wrong : List.of(PRIZES.replace("[100]", "[60,30]"), PRIZES.replace("500", "0"),
                PRIZES.replace("u7", "7"), PRIZES.replace("\"roundPercent\":100", "\"roundPercent\":101"))) {
            assertThat(send(request(path).PUT(HttpRequest.BodyPublishers.ofString(wrong))
                    .header("Content-Type", "application/json"), admin).statusCode()).as(wrong).isEqualTo(400);
        }

        assertThat(send(request(path).DELETE(), admin).statusCode()).isEqualTo(200);
        assertThat(send(request(path).DELETE(), admin).statusCode()).isEqualTo(200);
        assertThat(send(request(path).GET(), memberToken).body()).isEqualTo("{\"config\":null,\"version\":0,\"leavers\":[],\"moves\":[]}");
    }

    @Test
    void secondaryAdminsManagePredictionsWithoutTakingOwnership() throws Exception {
        var creator = user("creator-roles@test.invalid", "Creador");
        var delegate = user("delegate-roles@test.invalid", "Admin secundario");
        var league = leagueService.createLeague(NewLeague.custom("Liga delegada", creator.getGoogleEmail(),
                "Competición delegada", PoolFormat.MATCH_DAY).withPichichi(false));
        membershipService.join(league.getId(), delegate.getGoogleEmail());
        String token = jwtUtil.generateAccessToken(delegate.getId(), delegate.getGoogleEmail());
        String base = "/api/groups/" + league.getId();
        // Lee la liga antes de cambiar permisos para comprobar que después ve los nuevos.
        assertThat(send(request(base).GET(), token).statusCode()).isEqualTo(200);
        membershipService.setRole(league.getId(), delegate.getId(), creator.getGoogleEmail(), "ADMIN");
        var rename = request(base).PUT(HttpRequest.BodyPublishers.ofString("{\"name\":\"Nueva liga\"}"))
                .header("Content-Type", "application/json");
        assertThat(send(rename, token).statusCode()).isEqualTo(200);
        assertThat(send(request(base).DELETE(), token).statusCode()).isEqualTo(403);
        assertThat(send(request(base + "/members/" + creator.getId()).DELETE(), token).statusCode()).isEqualTo(400);
        assertThat(leagueService.getLeagueById(league.getId()).orElseThrow().getAdminUserId()).isEqualTo(creator.getId());
        membershipService.setRole(league.getId(), delegate.getId(), creator.getGoogleEmail(), "MEMBER");
        assertThat(send(rename, token).statusCode()).isEqualTo(403);
    }

    @Test
    void getLeagueByIdAlwaysReadsTheCurrentLeague() {
        UserAccount owner = user("owner-fresh@test.invalid", "Dueño");
        League league = leagueService.createLeague(NewLeague.custom("Liga original", owner.getGoogleEmail(),
                "Torneo de prueba", PoolFormat.MATCH_DAY).withPichichi(false));
        assertThat(leagueService.getLeagueById(league.getId()).orElseThrow().getName()).isEqualTo("Liga original");

        // Un cambio que no pasa por el servicio (y por tanto no invalida cachés) tiene que verse igualmente.
        jdbc.update("UPDATE leagues SET name = ? WHERE id = ?", "Liga renombrada", league.getId());

        assertThat(leagueService.getLeagueById(league.getId()).orElseThrow().getName()).isEqualTo("Liga renombrada");
    }

    @Test
    void theInvitationOnlyShowsWhoIsInsideByNameAndPhoto() throws Exception {
        String code = jdbc.queryForObject("SELECT join_code FROM leagues WHERE id = ?", String.class, leagueId);
        HttpResponse<String> preview = send(request("/api/groups/preview/" + code).GET(), null);
        assertThat(preview.statusCode()).isEqualTo(200);
        // Nombre visible y foto, con quien administra delante; ni emails, ni permisos, ni el código.
        assertThat(preview.body()).contains("\"memberCount\":2")
                .containsSubsequence("\"invitationMembers\"", "Admin", "Miembro")
                .doesNotContain("@test.invalid", code);

        // Con una sola persona no se cuenta: diría quién la ha creado.
        UserAccount owner = user("owner-alone@test.invalid", "Solitario");
        League alone = leagueService.createLeague(NewLeague.custom("Liga de uno", owner.getGoogleEmail(),
                "Torneo de prueba", PoolFormat.MATCH_DAY).withPichichi(false));
        assertThat(send(request("/api/groups/preview/" + alone.getJoinCode()).GET(), null).body())
                .contains("Liga de uno").doesNotContain("memberCount");
        // Fuera de la invitación, la ficha de la liga no los lleva.
        assertThat(send(request("/api/groups/" + leagueId).GET(), memberToken).body())
                .doesNotContain("memberCount", "invitationMembers");
    }

    private UserAccount user(String email, String name) {
        return users.save(UserAccount.builder().googleEmail(email).googleName(name).participantName(name).build());
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path));
    }

    private HttpResponse<String> send(HttpRequest.Builder request, String token) throws Exception {
        HttpRequest.Builder copy = request.copy();
        if (token != null) copy.header("Authorization", "Bearer " + token);
        return HTTP.send(copy.build(), HttpResponse.BodyHandlers.ofString());
    }
}
