package app.porrapp.config;

import app.porrapp.controller.AndroidAppController;
import app.porrapp.model.UserAccount;
import app.porrapp.service.account.AndroidAppVersionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.Instant;
import java.util.Optional;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(AndroidAppController.class)
@Import({SecurityConfig.class, JwtAuthFilter.class, RateLimitingFilter.class, CsrfOriginFilter.class})
class AndroidAppSecurityTest {
    private MockMvc mvc;
    @Autowired private WebApplicationContext context;
    @Autowired private FilterChainProxy securityFilterChain;
    @MockitoBean private AndroidAppVersionService versions;
    @MockitoBean private JwtUtil jwtUtil;
    @MockitoBean private app.porrapp.repository.UserAccountRepository users;

    @BeforeEach
    void configureSecurityChain() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityFilterChain).build();
    }

    private void authenticate() {
        when(jwtUtil.verify("test-session")).thenReturn(Optional.of(new JwtUtil.VerifiedToken("owner@test.invalid", 42L, Instant.now().plusSeconds(60))));
        when(users.findById(42L)).thenReturn(Optional.of(UserAccount.builder().id(42L).googleEmail("owner@test.invalid").build()));
    }

    @Test
    void requiresASession() throws Exception {
        mvc.perform(put("/api/users/me/android-app").contentType("application/json").content("{\"version\":12}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(versions);
    }

    @Test
    void recordsTheVersionOfTheAuthenticatedAccount() throws Exception {
        authenticate();
        mvc.perform(put("/api/users/me/android-app").header("Authorization", "Bearer test-session")
                        .contentType("application/json").content("{\"version\":12}"))
                .andExpect(status().isNoContent());
        verify(versions).record("owner@test.invalid", 12);
    }

    @Test
    void servesTheMinimumVersionAndBlocksNobodyByDefault() throws Exception {
        mvc.perform(get("/api/users/me/android-app")).andExpect(status().isUnauthorized());
        authenticate();
        mvc.perform(get("/api/users/me/android-app").header("Authorization", "Bearer test-session"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.minVersion").value(0));
    }

    @Test
    void rejectsMissingOrImpossibleVersions() throws Exception {
        authenticate();
        for (String body : new String[]{"{}", "{\"version\":0}", "{\"version\":-3}", "{\"version\":1000000}", "{\"version\":\"x\"}"}) {
            mvc.perform(put("/api/users/me/android-app").header("Authorization", "Bearer test-session")
                            .contentType("application/json").content(body))
                    .andExpect(status().isBadRequest());
        }
        verifyNoInteractions(versions);
    }
}
