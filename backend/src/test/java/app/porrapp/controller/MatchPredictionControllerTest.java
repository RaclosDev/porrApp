package app.porrapp.controller;

import app.porrapp.exception.BusinessException;
import app.porrapp.repository.UserAccountRepository;

import tools.jackson.databind.ObjectMapper;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchdayFixturePredictionDTO;
import app.porrapp.dto.MatchdayFriendPredictionDTO;
import app.porrapp.dto.MatchdaySubmissionDTO;
import app.porrapp.service.prediction.FriendPredictionsService;
import app.porrapp.service.prediction.MatchPredictionService;
import app.porrapp.service.notification.WebSocketService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.security.Principal;
import java.util.List;

import static org.mockito.ArgumentMatchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(MatchPredictionController.class)
@AutoConfigureMockMvc(addFilters = false)
class MatchPredictionControllerTest {

    @MockitoBean
    private UserAccountRepository userAccountRepository;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private MatchPredictionService matchPredictionService;

    @MockitoBean
    private FriendPredictionsService friendPredictionsService;

    @MockitoBean
    private app.porrapp.service.prediction.PredictionCopyService predictionCopyService;

    @MockitoBean
    private WebSocketService webSocketService;

    @MockitoBean
    private app.porrapp.config.JwtUtil jwtUtil;

    private static final Principal USER = () -> "user@test.com";

    @Test
    @DisplayName("GET /api/predictions/matchday devuelve la cartelera de partidos")
    void getMatchdayFixtures_ReturnsFixtures() throws Exception {
        MatchdayFixturePredictionDTO fixture = MatchdayFixturePredictionDTO.builder()
                .matchId(101L)
                .homeTeam("España")
                .awayTeam("Alemania")
                .locked(false)
                .build();

        Mockito.when(matchPredictionService.getMatchdayFixtures(any(), eq(10L), any()))
                .thenReturn(List.of(fixture));

        mockMvc.perform(get("/api/predictions/matchday?groupId=10").principal(USER))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].matchId").value(101))
                .andExpect(jsonPath("$[0].homeTeam").value("España"))
                .andExpect(jsonPath("$[0].awayTeam").value("Alemania"))
                .andExpect(jsonPath("$[0].locked").value(false));
    }

    @Test
    @DisplayName("POST /api/predictions/matchday guarda pronósticos correctamente")
    void submitMatchdayPredictions_Success() throws Exception {
        MatchdaySubmissionDTO dto = MatchdaySubmissionDTO.builder()
                .groupId(10L)
                .predictions(List.of(
                        MatchPredictionItemDTO.builder().matchId(101L).homeScore(2).awayScore(1).build()
                ))
                .build();

        Mockito.when(matchPredictionService.saveMatchdayPredictions(eq("user@test.com"), eq(10L), any()))
                .thenReturn(1);

        mockMvc.perform(post("/api/predictions/matchday").principal(USER)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.saved").value(1));

        Mockito.verify(webSocketService).notifyMatchPredictionsSaved(10L);
    }

    @Test
    @DisplayName("POST /api/predictions/matchday devuelve 400 si el partido está bloqueado por plazo")
    void submitMatchdayPredictions_ReturnsBadRequestIfLocked() throws Exception {
        MatchdaySubmissionDTO dto = MatchdaySubmissionDTO.builder()
                .groupId(10L)
                .predictions(List.of(
                        MatchPredictionItemDTO.builder().matchId(102L).homeScore(1).awayScore(1).build()
                ))
                .build();

        Mockito.when(matchPredictionService.saveMatchdayPredictions(eq("user@test.com"), eq(10L), any()))
                .thenThrow(BusinessException.conflict("El partido ya ha comenzado y está bloqueado."));

        mockMvc.perform(post("/api/predictions/matchday").principal(USER)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("El partido ya ha comenzado y está bloqueado."));
    }

    @Test
    @DisplayName("Copiar a otra liga avisa a la de destino, y solo si se copió algo")
    void copyNotifiesTheTargetLeague() throws Exception {
        Mockito.when(predictionCopyService.targets("user@test.com", 10L, "Jornada 2"))
                .thenReturn(List.of(new app.porrapp.dto.PredictionCopyTargetDTO(11L, "Otra", 7)));
        mockMvc.perform(get("/api/predictions/matchday/copy").param("groupId", "10").param("round", "Jornada 2")
                        .principal(USER))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].leagueId").value(11))
                .andExpect(jsonPath("$[0].leagueName").value("Otra"))
                .andExpect(jsonPath("$[0].count").value(7));

        String body = "{\"fromGroupId\":10,\"toGroupId\":11,\"round\":\"Jornada 2\"}";
        Mockito.when(predictionCopyService.copy("user@test.com", 10L, 11L, "Jornada 2")).thenReturn(7, 0);
        for (int saved : new int[] {7, 0}) {
            mockMvc.perform(post("/api/predictions/matchday/copy").principal(USER)
                            .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.saved").value(saved));
        }
        Mockito.verify(webSocketService, Mockito.times(1)).notifyMatchPredictionsSaved(11L);

        mockMvc.perform(post("/api/predictions/matchday/copy").principal(USER)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"fromGroupId\":10,\"toGroupId\":11}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("GET /api/predictions/matchday/matches/{matchId}/predictions devuelve los pronósticos de los miembros")
    void getMatchdayFriendPredictions_ReturnsList() throws Exception {
        MatchdayFriendPredictionDTO friendPrediction = MatchdayFriendPredictionDTO.builder()
                .userId(1L)
                .participantName("Carlos")
                .homeScore(2)
                .awayScore(1)
                .sign("1")
                .pointsAwarded(5)
                .isExactScore(true)
                .hasPredicted(true)
                .build();

        Mockito.when(friendPredictionsService.getFriendPredictionsForMatch(eq("user@test.com"), eq(10L), eq(101L)))
                .thenReturn(List.of(friendPrediction));

        mockMvc.perform(get("/api/predictions/matchday/matches/101/predictions").principal(USER)
                        .param("groupId", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].participantName").value("Carlos"))
                .andExpect(jsonPath("$[0].pointsAwarded").value(5))
                .andExpect(jsonPath("$[0].sign").value("1"));
    }
}
