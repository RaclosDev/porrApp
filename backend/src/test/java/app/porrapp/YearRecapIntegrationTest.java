package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.YearRecapDTO;
import app.porrapp.dto.YearRecapDTO.Card;
import app.porrapp.dto.YearRecapDTO.Row;
import app.porrapp.model.UserAccount;
import app.porrapp.model.YearRecap;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.repository.YearRecapRepository;
import app.porrapp.service.account.YearRecapService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** El resumen del año se abre sin sesión con su enlace, y queda apuntado quién lo ha visto. */
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class YearRecapIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private MockMvc mvc;
    @Autowired private YearRecapService service;
    @Autowired private YearRecapRepository recaps;
    @Autowired private UserAccountRepository users;

    @Test
    void openingFinishingAndSharingAreRecordedWithoutASession() throws Exception {
        UserAccount owner = user();
        UserAccount rival = user();
        String token = save(owner, rival);

        mvc.perform(get("/api/recaps/" + token)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.name").value(owner.getParticipantName()))
                .andExpect(jsonPath("$.people['" + rival.getId() + "'].name").value(rival.getParticipantName()))
                .andExpect(jsonPath("$.cards[0].rows[0].value").value("2.º"))
                .andExpect(jsonPath("$.leagues").isEmpty())
                .andExpect(jsonPath("$..email").isEmpty());
        // Un filtro de correo que sigue el enlace no cuenta como visita.
        assertThat(row(owner).firstOpenedAt()).isNull();

        for (String event : List.of("OPENED", "OPENED", "FINISHED", "SHARED", "FINISHED")) {
            mvc.perform(post("/api/recaps/" + token + "/events").contentType(MediaType.APPLICATION_JSON)
                    .content("{\"event\":\"" + event + "\"}")).andExpect(status().isNoContent());
        }

        YearRecapDTO.AdminRow seen = row(owner);
        assertThat(seen.openCount()).isEqualTo(2);
        assertThat(seen.firstOpenedAt()).isBefore(seen.lastOpenedAt());
        assertThat(seen.finishedAt()).isNotNull();
        assertThat(seen.sharedAt()).isNotNull();
    }

    @Test
    void anUnknownLinkShowsNothingAndTheListNeedsAnAdmin() throws Exception {
        mvc.perform(get("/api/recaps/inventado")).andExpect(status().isNotFound());
        mvc.perform(post("/api/recaps/inventado/events").contentType(MediaType.APPLICATION_JSON)
                .content("{\"event\":\"OPENED\"}")).andExpect(status().isNotFound());
        mvc.perform(get("/api/admin/recaps")).andExpect(status().isUnauthorized());
    }

    private YearRecapDTO.AdminRow row(UserAccount user) {
        return service.adminList().stream().filter(r -> r.userId() == user.getId()).findFirst().orElseThrow();
    }

    private String save(UserAccount owner, UserAccount rival) {
        YearRecap recap = new YearRecap();
        recap.setUser(owner);
        recap.setYear(2026);
        recap.setToken(UUID.randomUUID().toString().replace("-", ""));
        recap.setCards(List.of(new Card("blue", "Liga de prueba", 987654321L, null, null, null, null, null,
                "Título", null, List.of(new Row("LaLiga", "2.º", null, "/flags/es.svg", null, rival.getId(), null)),
                null, null, null, null)));
        return recaps.saveAndFlush(recap).getToken();
    }

    private UserAccount user() {
        String key = UUID.randomUUID().toString().substring(0, 8);
        return users.save(UserAccount.builder().googleEmail(key + "@test.invalid").googleSub("sub-" + key)
                .participantName("Persona " + key).build());
    }
}
