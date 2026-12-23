package app.porrapp.config;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.filter.ForwardedHeaderFilter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.*;

class RateLimitingFilterTest {

    private RateLimitingFilter rateLimitingFilter;
    private FilterChain filterChain;

    @BeforeEach
    void setUp() {
        rateLimitingFilter = new RateLimitingFilter();
        ReflectionTestUtils.setField(rateLimitingFilter, "enabled", true);
        ReflectionTestUtils.setField(rateLimitingFilter, "maxRequestsPerMinute", 5);
        filterChain = mock(FilterChain.class);
    }

    @Test
    @DisplayName("Peticiones dentro del límite son procesadas normalmente")
    void allowsRequestsWithinLimit() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/matches");
        request.setRemoteAddr("192.168.1.10");
        MockHttpServletResponse response = new MockHttpServletResponse();

        rateLimitingFilter.doFilterInternal(request, response, filterChain);

        assertEquals(200, response.getStatus());
        verify(filterChain, times(1)).doFilter(request, response);
    }

    @Test
    @DisplayName("Peticiones que superan el límite reciben HTTP 429 Too Many Requests")
    void blocksRequestsExceedingLimit() throws Exception {
        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/predictions");
            req.setRemoteAddr("10.0.0.1");
            MockHttpServletResponse res = new MockHttpServletResponse();
            rateLimitingFilter.doFilterInternal(req, res, filterChain);
            assertEquals(200, res.getStatus());
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("GET", "/api/predictions");
        blockedReq.setRemoteAddr("10.0.0.1");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();

        rateLimitingFilter.doFilterInternal(blockedReq, blockedRes, filterChain);

        assertEquals(429, blockedRes.getStatus());
        assertEquals("60", blockedRes.getHeader("Retry-After"));
        verify(filterChain, times(5)).doFilter(any(), any());
    }

    @Test
    @DisplayName("Las fotos no agotan el cupo que hace falta para renovar la sesión, y el total no crece")
    void imagesLeaveRoomForSessionRefresh() throws Exception {
        ReflectionTestUtils.setField(rateLimitingFilter, "maxRequestsPerMinute", 12);
        for (int i = 0; i < 30; i++) {
            assertEquals(i < 10 ? 200 : 429, statusOf("GET", "/api/users/7/avatar/abc"));
        }
        assertEquals(200, statusOf("POST", "/api/auth/session/refresh"));
        assertEquals(200, statusOf("POST", "/api/auth/session/refresh"));
        assertEquals(429, statusOf("POST", "/api/auth/session/refresh"));
    }

    private int statusOf(String method, String path) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setRemoteAddr("10.0.0.9");
        MockHttpServletResponse response = new MockHttpServletResponse();
        rateLimitingFilter.doFilterInternal(request, response, filterChain);
        return response.getStatus();
    }

    @Test
    @DisplayName("Rutas no limitadas pasan libremente sin restricción")
    void nonRateLimitedPathsBypassCheck() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/actuator/health");
        request.setRemoteAddr("10.0.0.2");
        MockHttpServletResponse response = new MockHttpServletResponse();

        rateLimitingFilter.doFilterInternal(request, response, filterChain);

        assertEquals(200, response.getStatus());
        verify(filterChain, times(1)).doFilter(request, response);
    }

    @ParameterizedTest
    @CsvSource({
            "GET, /api/groups/preview/ABCDEF",
            "GET, /join/ABCDEF",
            "GET, /join/ABCDEF/image.png",
            "POST, /api/groups/join"
    })
    @DisplayName("Las rutas de invitación también tienen límite, para no probar códigos por fuerza bruta")
    void invitationPathsAreRateLimited(String method, String path) throws Exception {
        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest(method, path);
            req.setRemoteAddr("10.0.0.3");
            MockHttpServletResponse res = new MockHttpServletResponse();
            rateLimitingFilter.doFilterInternal(req, res, filterChain);
            assertEquals(200, res.getStatus());
        }

        MockHttpServletRequest blocked = new MockHttpServletRequest(method, path);
        blocked.setRemoteAddr("10.0.0.3");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        rateLimitingFilter.doFilterInternal(blocked, blockedRes, filterChain);

        assertEquals(429, blockedRes.getStatus());
    }

    @Test
    @DisplayName("Una ruta de login con escapes cuenta como login: /api/%61uth/ es /api/auth/")
    void encodedLoginPathsShareTheLoginLimit() throws Exception {
        ReflectionTestUtils.setField(rateLimitingFilter, "maxRequestsPerMinute", 1000);
        for (int i = 0; i < 15; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/%61uth/password/login");
            req.setRemoteAddr("10.0.0.9");
            MockHttpServletResponse res = new MockHttpServletResponse();
            rateLimitingFilter.doFilterInternal(req, res, filterChain);
            assertEquals(200, res.getStatus());
        }

        MockHttpServletRequest blocked = new MockHttpServletRequest("POST", "/api/%61uth/password/login");
        blocked.setRemoteAddr("10.0.0.9");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        rateLimitingFilter.doFilterInternal(blocked, blockedRes, filterChain);

        assertEquals(429, blockedRes.getStatus());
    }

    private MockHttpServletRequest proxied(String forwardedFor) {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/predictions");
        req.setRemoteAddr("100.64.0.2"); // proxy de Railway
        req.addHeader("X-Forwarded-For", forwardedFor);
        return req;
    }

    @Test
    @DisplayName("La IP es el último salto de X-Forwarded-For; CF-Connecting-IP y X-Real-IP se ignoran")
    void usesLastForwardedHopAndIgnoresClientHeaders() {
        MockHttpServletRequest req = proxied("6.6.6.6, 203.0.113.7");
        req.addHeader("CF-Connecting-IP", "7.7.7.7");
        req.addHeader("X-Real-IP", "8.8.8.8");

        assertEquals("203.0.113.7", rateLimitingFilter.getClientIp(req));
    }

    @Test
    @DisplayName("Sin X-Forwarded-For se usa la dirección de la conexión")
    void fallsBackToRemoteAddr() {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/predictions");
        req.setRemoteAddr("192.0.2.1");

        assertEquals("192.0.2.1", rateLimitingFilter.getClientIp(req));
    }

    @Test
    @DisplayName("Sin proxies de confianza (docker compose) X-Forwarded-For se ignora y no permite saltar el límite")
    void ignoresForwardedForWithoutTrustedProxies() {
        ReflectionTestUtils.setField(rateLimitingFilter, "trustedProxyHops", 0);
        MockHttpServletRequest req = proxied("6.6.6.6");
        req.setRemoteAddr("192.0.2.1");

        assertEquals("192.0.2.1", rateLimitingFilter.getClientIp(req));
    }

    @Test
    @DisplayName("Con dos proxies de confianza se toma el penúltimo salto")
    void honoursConfiguredProxyHops() {
        ReflectionTestUtils.setField(rateLimitingFilter, "trustedProxyHops", 2);

        assertEquals("203.0.113.7", rateLimitingFilter.getClientIp(proxied("6.6.6.6, 203.0.113.7, 172.70.1.1")));
    }

    @Test
    @DisplayName("Cambiar la IP falsa del principio de X-Forwarded-For no salta el límite, ni detrás de ForwardedHeaderFilter")
    void spoofedForwardedForDoesNotBypassLimit() throws Exception {
        ForwardedHeaderFilter forwarded = new ForwardedHeaderFilter();
        FilterChain throughLimiter = (r, s) -> rateLimitingFilter.doFilter(r, s, filterChain);

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = proxied("10.9.9." + i + ", 203.0.113.7");
            req.addHeader("CF-Connecting-IP", "10.8.8." + i);
            MockHttpServletResponse res = new MockHttpServletResponse();
            forwarded.doFilter(req, res, throughLimiter);
            assertEquals(200, res.getStatus());
        }

        MockHttpServletResponse blocked = new MockHttpServletResponse();
        forwarded.doFilter(proxied("10.9.9.99, 203.0.113.7"), blocked, throughLimiter);

        assertEquals(429, blocked.getStatus());
    }

    @Test
    @DisplayName("Con sesión el cupo es por usuario, aunque compartan IP; un token falso cuenta por IP")
    void limitsPerUserWhenAuthenticated() throws Exception {
        JwtUtil jwtUtil = new JwtUtil("secreto-de-pruebas-de-mas-de-32-caracteres-123", new org.springframework.mock.env.MockEnvironment());
        rateLimitingFilter = new RateLimitingFilter(jwtUtil);
        ReflectionTestUtils.setField(rateLimitingFilter, "enabled", true);
        ReflectionTestUtils.setField(rateLimitingFilter, "maxRequestsPerMinute", 5);
        String ana = jwtUtil.generateAccessToken(1L, "ana@test.com");
        String luis = jwtUtil.generateAccessToken(2L, "luis@test.com");

        for (int i = 0; i < 5; i++) {
            assertEquals(200, send(ana).getStatus());
        }
        assertEquals(429, send(ana).getStatus());
        assertEquals(200, send(luis).getStatus(), "otro usuario en la misma wifi tiene su propio cupo");

        for (int i = 0; i < 5; i++) {
            assertEquals(200, send("token-inventado-" + i).getStatus());
        }
        assertEquals(429, send("token-inventado-x").getStatus(), "los tokens no válidos comparten el cupo de la IP");
    }

    private MockHttpServletResponse send(String token) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/predictions");
        req.setRemoteAddr("10.0.0.50");
        req.addHeader("Authorization", "Bearer " + token);
        MockHttpServletResponse res = new MockHttpServletResponse();
        rateLimitingFilter.doFilterInternal(req, res, filterChain);
        return res;
    }

    @Test
    @DisplayName("El mapa de contadores no pasa del tope de IPs")
    void counterMapIsBounded() throws Exception {
        ReflectionTestUtils.setField(rateLimitingFilter, "maxTrackedClients", 50);

        for (int i = 0; i < 500; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/matches");
            req.setRemoteAddr("198.51." + (i / 250) + "." + (i % 250));
            rateLimitingFilter.doFilterInternal(req, new MockHttpServletResponse(), filterChain);
            assertTrue(rateLimitingFilter.trackedClients() <= 50);
        }
    }
}
