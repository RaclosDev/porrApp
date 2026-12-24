package app.porrapp.controller;

import app.porrapp.config.JwtUtil;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.WebSocketService;
import app.porrapp.service.prediction.CustomCompetitionService;
import app.porrapp.service.prediction.CustomLockService;
import app.porrapp.service.prediction.MatchSelectionService;
import app.porrapp.service.sync.OnDemandCompetitionImport;
import app.porrapp.service.tournament.OfficialCompetitionLinkService;
import app.porrapp.sports.EspnNbaDataProvider;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Cambiar los partidos o el cierre de una liga avisa a quien la tiene abierta; consultarlo, no. */
@WebMvcTest({MatchSelectionController.class, CustomCompetitionController.class})
@AutoConfigureMockMvc(addFilters = false)
@MockitoBean(types = {UserAccountRepository.class, LeagueRepository.class, JwtUtil.class,
        OnDemandCompetitionImport.class, OfficialCompetitionLinkService.class, EspnNbaDataProvider.class})
class LeagueChangeNoticeTest {

    @Autowired private MockMvc mockMvc;
    @MockitoBean private WebSocketService webSocketService;
    @MockitoBean private MatchSelectionService matchSelectionService;
    @MockitoBean private CustomCompetitionService customCompetitionService;

    @Test
    @DisplayName("Quitar o añadir partidos avisa a la liga")
    void changingTheMatchesNotifies() throws Exception {
        mockMvc.perform(put("/api/groups/10/competition/match-selection").principal(() -> "admin@test.com")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"mode\": \"ALL\"}"))
                .andExpect(status().isOk());
        verify(webSocketService).notifyLeagueChanged(10L);
    }

    @Test
    @DisplayName("Cambiar el cierre avisa a la liga; preguntar qué cerraría, no")
    void changingTheLockNotifies() throws Exception {
        when(customCompetitionService.lockState(10L, "admin@test.com")).thenReturn(new CustomLockService.LockState(
                PredictionLockMode.PER_MATCH, 60, null, List.of(), List.of(), false, false, null));
        String config = "{\"mode\": \"PER_MATCH\", \"offsetMinutes\": 60}";

        mockMvc.perform(post("/api/groups/10/competition/lock/closing").principal(() -> "admin@test.com")
                .contentType(MediaType.APPLICATION_JSON).content(config)).andExpect(status().isOk());
        verify(webSocketService, never()).notifyLeagueChanged(any());

        mockMvc.perform(put("/api/groups/10/competition/lock").principal(() -> "admin@test.com")
                .contentType(MediaType.APPLICATION_JSON).content(config)).andExpect(status().isOk());
        verify(webSocketService).notifyLeagueChanged(10L);
    }
}
