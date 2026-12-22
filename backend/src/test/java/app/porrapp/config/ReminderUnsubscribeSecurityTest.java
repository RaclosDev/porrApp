package app.porrapp.config;

import app.porrapp.controller.ReminderUnsubscribeController;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.notification.ReminderUnsubscribe;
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

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** La baja del correo funciona sin sesión, pero solo con la firma del servidor y nunca con un GET. */
@WebMvcTest(ReminderUnsubscribeController.class)
@Import({SecurityConfig.class, JwtAuthFilter.class, RateLimitingFilter.class, CsrfOriginFilter.class, JwtUtil.class,
        ReminderUnsubscribe.class})
class ReminderUnsubscribeSecurityTest {
    private MockMvc mvc;
    @Autowired private WebApplicationContext context;
    @Autowired private FilterChainProxy securityFilterChain;
    @Autowired private JwtUtil jwtUtil;
    @MockitoBean private UserAccountRepository users;
    private final UserAccount ana = UserAccount.builder().id(42L).googleEmail("ana@test.invalid").build();

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityFilterChain).build();
        when(users.findById(42L)).thenReturn(Optional.of(ana));
    }

    private String url(long account) {
        return "/baja-avisos?c=" + account + "&f=" + jwtUtil.signature("baja-recordatorios", "42");
    }

    @Test
    void theMailProgramUnsubscribesWithOneRequestAndNoSession() throws Exception {
        for (int i = 0; i < 2; i++) {
            mvc.perform(post(url(42)).contentType("application/x-www-form-urlencoded")
                            .content("List-Unsubscribe=One-Click"))
                    .andExpect(status().isOk()).andExpect(content().string(containsString("Recordatorios desactivados")));
        }
        assertThat(ana.isMatchRemindersEnabled()).isFalse();
    }

    @Test
    void openingTheLinkOnlyAsks() throws Exception {
        mvc.perform(get(url(42))).andExpect(status().isOk())
                .andExpect(content().string(containsString("method=\"post\"")));
        assertThat(ana.isMatchRemindersEnabled()).isTrue();
    }

    @Test
    void aSignatureOfAnotherAccountIsWorthNothing() throws Exception {
        for (String bad : new String[] {url(43), "/baja-avisos", "/baja-avisos?c=42&f=x",
                "/baja-avisos?c=<script>&f=\"><script>", "/baja-avisos?c=" + "9".repeat(40) + "&f=x"}) {
            mvc.perform(post("/").uri(java.net.URI.create(bad.replace("<", "%3C").replace(">", "%3E").replace("\"", "%22"))))
                    .andExpect(status().isBadRequest());
            mvc.perform(get("/").uri(java.net.URI.create(bad.replace("<", "%3C").replace(">", "%3E").replace("\"", "%22"))))
                    .andExpect(status().isBadRequest());
        }
        assertThat(ana.isMatchRemindersEnabled()).isTrue();
    }
}
