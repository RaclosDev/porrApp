package app.porrapp.config;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;

import static org.junit.jupiter.api.Assertions.*;

class JwtUtilTest {

    private static final String SECRET = "un-secreto-muy-seguro-de-mas-de-32-caracteres-123456";

    @Test
    void productionProfileFromASpringPropertySourceRejectsAnEmptySecret() {
        try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(
                    new org.springframework.core.env.MapPropertySource("application-test", java.util.Map.of(
                            "spring.profiles.active", "metrics,prod", "app.jwt.secret", "")));
            context.register(JwtUtil.class);
            assertThrows(org.springframework.beans.factory.BeanCreationException.class, context::refresh);
        }
    }

    /** JWT como los que emitía la versión anterior: sin typ, email en sub y en el claim email, 7 días. */
    static String legacyToken(String secret, String subject, String email, Instant expiresAt) {
        var builder = Jwts.builder()
                .subject(subject)
                .issuedAt(Date.from(expiresAt.minus(Duration.ofDays(7))))
                .expiration(Date.from(expiresAt));
        if (email != null) builder.claim("email", email);
        return builder.signWith(Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8))).compact();
    }

    @Test
    @DisplayName("El access token lleva typ at+jwt, el id en sub y el email, y dura 15 minutos")
    void accessTokenRoundTrip() {
        JwtUtil jwtUtil = new JwtUtil(SECRET, new MockEnvironment());

        String token = jwtUtil.generateAccessToken(42L, "ana@test.com");
        JwtUtil.VerifiedToken verified = jwtUtil.verify(token).orElseThrow();

        assertEquals("ana@test.com", verified.email());
        assertEquals(42L, verified.userId());
        long minutes = Duration.between(Instant.now(), verified.expiresAt()).toMinutes();
        assertTrue(minutes >= 14 && minutes <= 15, "caduca en " + minutes + " minutos");
        String header = new String(Base64.getUrlDecoder().decode(token.split("\\.")[0]), StandardCharsets.UTF_8);
        assertTrue(header.contains("\"typ\":\"at+jwt\""), header);
    }

    @Test
    @DisplayName("Los JWT de 7 días de antes de la v5 ya no se aceptan, aunque no hayan caducado")
    void rejectsLegacyTokens() {
        JwtUtil jwtUtil = new JwtUtil(SECRET, new MockEnvironment());
        Instant expiresAt = Instant.now().plus(Duration.ofDays(3));

        assertTrue(jwtUtil.verify(legacyToken(SECRET, "ana@test.com", "ana@test.com", expiresAt)).isEmpty());
        assertTrue(jwtUtil.verify(legacyToken(SECRET, "Ana", null, expiresAt)).isEmpty());
    }

    @Test
    @DisplayName("Rechaza tokens caducados, de otra clave, de otro tipo o mal formados")
    void rejectsInvalidTokens() {
        JwtUtil jwtUtil = new JwtUtil(SECRET, new MockEnvironment());
        var key = Keys.hmacShaKeyFor(SECRET.getBytes(StandardCharsets.UTF_8));

        String expired = Jwts.builder().header().type("at+jwt").and()
                .subject("42").claim("email", "ana@test.com")
                .expiration(Date.from(Instant.now().minusSeconds(5)))
                .signWith(key).compact();
        String otherType = Jwts.builder().header().type("JWT").and()
                .subject("42").claim("email", "ana@test.com")
                .expiration(Date.from(Instant.now().plusSeconds(60)))
                .signWith(key).compact();
        String withoutExpiry = Jwts.builder().header().type("at+jwt").and()
                .subject("42").claim("email", "ana@test.com")
                .signWith(key).compact();
        String otherKey = new JwtUtil("otro-secreto-distinto-de-mas-de-32-caracteres-999", new MockEnvironment())
                .generateAccessToken(42L, "ana@test.com");

        assertTrue(jwtUtil.verify(expired).isEmpty());
        assertTrue(jwtUtil.verify(otherType).isEmpty());
        assertTrue(jwtUtil.verify(withoutExpiry).isEmpty());
        assertTrue(jwtUtil.verify(otherKey).isEmpty());
        assertTrue(jwtUtil.verify("no-es-un-jwt").isEmpty());
        assertTrue(jwtUtil.verify("").isEmpty());
    }

    @Test
    @DisplayName("Genera clave en memoria segura sin fallar si secret es nulo, corto o de plantilla")
    void insecureSecretFallsBackToAnEphemeralKey() {
        for (String secret : new String[] {"", "1234567890123456789012345678901234567890",
                "super-secret-jwt-key-change-me-in-production"}) {
            JwtUtil jwtUtil = new JwtUtil(secret, new MockEnvironment());
            String token = jwtUtil.generateAccessToken(1L, "fallback@test.com");
            assertEquals("fallback@test.com", jwtUtil.verify(token).orElseThrow().email());
        }
        // La clave efímera no es el secreto de plantilla: un token firmado con él no vale.
        String template = "super-secret-jwt-key-change-me-in-production";
        String signedWithTemplate = Jwts.builder()
                .header().type("at+jwt").and()
                .subject("1")
                .claim("email", "x@test.com")
                .expiration(Date.from(Instant.now().plusSeconds(60)))
                .signWith(Keys.hmacShaKeyFor(template.getBytes(StandardCharsets.UTF_8)))
                .compact();
        assertTrue(new JwtUtil(template, new MockEnvironment()).verify(signedWithTemplate).isEmpty());
    }

    @Test
    @DisplayName("Lanza IllegalStateException en perfil de producción si JWT_SECRET es inseguro")
    void testFailsInProductionWithInsecureSecret() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("metrics", "prod");
        assertThrows(IllegalStateException.class,
                () -> new JwtUtil("super-secret-jwt-key-change-me-in-production", environment));
        assertThrows(IllegalStateException.class, () -> new JwtUtil("", environment));
        assertThrows(IllegalStateException.class, () -> new JwtUtil("too-short-key", environment));
    }

    @Test
    @DisplayName("Una clave que estuvo en el historial público se reconoce por su huella, sin escribirla aquí")
    void knowsLeakedSecretsByTheirHash() {
        assertTrue(JwtUtil.LEAKED_SECRET_HASHES.stream().allMatch(hash -> hash.matches("[0-9a-f]{64}")));
        // Vector conocido de SHA-256: si la huella se calculase de otra forma, no coincidiría ninguna.
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", JwtUtil.sha256("abc"));
    }

    @Test
    @DisplayName("Con una clave filtrada, producción arranca pero no firma con ella")
    void replacesLeakedSecretInProduction() {
        MockEnvironment prod = new MockEnvironment();
        prod.setActiveProfiles("prod");

        JwtUtil replaced = new JwtUtil(SECRET, prod, java.util.Set.of(JwtUtil.sha256(SECRET)));

        assertNotEquals(new JwtUtil(SECRET, prod).signature("baja", "1"), replaced.signature("baja", "1"));
        assertNotEquals(new JwtUtil(SECRET, prod, java.util.Set.of(JwtUtil.sha256(SECRET))).signature("baja", "1"),
                replaced.signature("baja", "1"));
    }

    @Test
    @DisplayName("La firma de un enlace depende del uso, del valor y de la clave")
    void signsLinksPerPurpose() {
        JwtUtil jwtUtil = new JwtUtil(SECRET, new MockEnvironment());

        assertEquals(jwtUtil.signature("baja", "1"), jwtUtil.signature("baja", "1"));
        assertNotEquals(jwtUtil.signature("baja", "1"), jwtUtil.signature("baja", "2"));
        assertNotEquals(jwtUtil.signature("baja", "1"), jwtUtil.signature("otro", "1"));
        assertNotEquals(jwtUtil.signature("baja", "1"),
                new JwtUtil(SECRET + "x", new MockEnvironment()).signature("baja", "1"));
    }
}
