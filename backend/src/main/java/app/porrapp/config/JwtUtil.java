package app.porrapp.config;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jws;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.HexFormat;
import java.util.Optional;

/**
 * Firma y verifica los access tokens de la aplicación (JWT HS256).
 * <p>
 * El access token dura {@link #ACCESS_TOKEN_TTL} y no se puede revocar: lo que mantiene la
 * sesión es el refresh token ({@code SessionService}). Lleva la cabecera {@code typ: at+jwt}
 * (RFC 9068), {@code sub} con el id del usuario y el claim {@code email} del momento de emisión.
 * El filtro resuelve por id el email actual para identificar al usuario en el resto del backend.
 * Cualquier otro token, incluidos los JWT de 7 días sin {@code typ} de antes de la v5, se rechaza.
 * </p>
 */
@Component
public class JwtUtil {

    private static final Logger log = LoggerFactory.getLogger(JwtUtil.class);

    /**
     * 15 minutos: es lo que puede seguir usándose un access token robado tras un logout o tras
     * detectar una reutilización, porque no se puede revocar. Renovarlo cuesta una petición
     * cada 15 minutos de uso, y el WebSocket es anónimo, así que no hay conexiones largas que
     * dependan de él.
     */
    public static final Duration ACCESS_TOKEN_TTL = Duration.ofMinutes(15);

    private static final String ACCESS_TOKEN_TYPE = "at+jwt";
    private static final String EMAIL_CLAIM = "email";

    // Clave criptográfica para firma y verificación HMAC-SHA256
    private final SecretKey key;

    // Lista de claves por defecto de ejemplo o inseguras que jamás deben aceptarse
    private static final java.util.Set<String> INSECURE_DEFAULT_SECRETS = java.util.Set.of(
            "1234567890123456789012345678901234567890",
            "super-secret-jwt-key-change-me-in-production",
            "your-256-bit-secret-your-256-bit-secret-here"
    );

    /**
     * SHA-256 de claves que han estado en el historial público del repositorio (la que traía por defecto
     * application.properties el 25-oct-2026): cualquiera podría firmar tokens con ellas. Se guarda su huella para
     * no usarlas sin volver a publicarlas.
     */
    static final java.util.Set<String> LEAKED_SECRET_HASHES = java.util.Set.of(
            "af8317746ff31951c5fa91f3934ba4ebd0cb8e7055b38e2fe363c439d2fb44a4");

    /**
     * Constructor que inyecta el secreto JWT.
     * Si no se provee en el entorno, es débil o es un valor de ejemplo:
     * - En producción: aborta el arranque lanzando IllegalStateException. Si es una clave filtrada, arranca con una
     *   nueva en memoria: nadie puede firmar con la vieja y la web no se cae. Las sesiones siguen (el refresh token
     *   no depende de esta clave), pero los enlaces de baja de los correos dejan de valer en cada arranque.
     * - En desarrollo/test: genera una clave criptográfica segura de 256 bits efímera en memoria.
     *
     * @param secret Clave secreta (mínimo 256 bits recomendados para HS256)
     * @param environment entorno de Spring, incluidos perfiles de argumentos y archivos de configuración
     */
    @Autowired
    public JwtUtil(@Value("${app.jwt.secret:}") String secret, Environment environment) {
        this(secret, environment, LEAKED_SECRET_HASHES);
    }

    JwtUtil(String secret, Environment environment, java.util.Set<String> leakedHashes) {
        boolean leaked = secret != null && leakedHashes.contains(sha256(secret.trim()));
        boolean isInsecure = leaked || isSecretInsecure(secret);
        boolean isProd = environment.acceptsProfiles(Profiles.of("prod"));

        if (isInsecure) {
            if (isProd && leaked) {
                this.key = Jwts.SIG.HS256.key().build();
                log.error("JWT_SECRET es una clave que estuvo en el historial público: no se usa. Se ha generado una en " +
                        "memoria; cambia la variable JWT_SECRET por una nueva.");
                return;
            }
            if (isProd) {
                throw new IllegalStateException(
                        "ERROR CRÍTICO DE SEGURIDAD: En perfil de producción es obligatorio configurar una variable " +
                        "JWT_SECRET robusta de al menos 32 bytes (256 bits) y que no sea una clave de ejemplo o plantilla.");
            }
            this.key = Jwts.SIG.HS256.key().build();
            log.warn("AVISO DE SEGURIDAD: La variable JWT_SECRET no está configurada o usa una clave de plantilla débil. " +
                     "Se ha generado una clave segura de 256 bits efímera en memoria para no interrumpir desarrollo/tests. " +
                     "Configura JWT_SECRET con un valor secreto robusto en producción.");
        } else {
            this.key = Keys.hmacShaKeyFor(secret.trim().getBytes(StandardCharsets.UTF_8));
            log.info("JwtUtil inicializado con éxito usando JWT_SECRET inyectado.");
        }
    }

    private static boolean isSecretInsecure(String secret) {
        if (secret == null || secret.isBlank()) return true;
        String trimmed = secret.trim();
        if (trimmed.getBytes(StandardCharsets.UTF_8).length < 32) return true;
        if (INSECURE_DEFAULT_SECRETS.contains(trimmed)) return true;
        String lower = trimmed.toLowerCase();
        return lower.contains("change-me") || lower.contains("example");
    }

    static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 no disponible", e);
        }
    }

    /**
     * Firma de un valor para un uso concreto (HMAC-SHA256, base64url). Lo firmado empieza por el uso y lleva dos
     * puntos, que no aparecen en lo que firma un JWT: una firma de aquí no vale como token, ni la de un uso para otro.
     */
    public String signature(String purpose, String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getEncoded(), "HmacSHA256"));
            return Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(mac.doFinal((purpose + ":" + value).getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 no disponible", e);
        }
    }

    /** Access token de {@link #ACCESS_TOKEN_TTL} para el usuario. */
    public String generateAccessToken(Long userId, String email) {
        Instant now = Instant.now();
        return Jwts.builder()
                .header().type(ACCESS_TOKEN_TYPE).and()
                .subject(String.valueOf(userId))
                .claim(EMAIL_CLAIM, email)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(ACCESS_TOKEN_TTL)))
                .signWith(key)
                .compact();
    }

    /**
     * Comprueba firma, caducidad y {@code typ: at+jwt}; cualquier otro token se rechaza.
     */
    public Optional<VerifiedToken> verify(String token) {
        Jws<Claims> jws;
        try {
            jws = Jwts.parser().verifyWith(key).build().parseSignedClaims(token);
        } catch (JwtException | IllegalArgumentException e) {
            return Optional.empty();
        }
        Claims claims = jws.getPayload();
        String type = jws.getHeader().getType();
        Instant expiresAt = claims.getExpiration() != null ? claims.getExpiration().toInstant() : null;
        if (expiresAt == null) {
            return Optional.empty();
        }
        String email = claims.get(EMAIL_CLAIM, String.class);

        if (!ACCESS_TOKEN_TYPE.equals(type)) {
            return Optional.empty();
        }
        Long userId = parseUserId(claims.getSubject());
        if (userId == null || email == null) return Optional.empty();
        return Optional.of(new VerifiedToken(email, userId, expiresAt));
    }

    private static Long parseUserId(String subject) {
        try {
            return subject != null ? Long.valueOf(subject) : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /**
     * Token con firma y caducidad válidas.
     *
     * @param email     email de la cuenta en el momento de emisión
     * @param userId    id del usuario
     * @param expiresAt caducidad (claim {@code exp})
     */
    public record VerifiedToken(String email, Long userId, Instant expiresAt) {
    }
}
