package app.porrapp.service.account;

import app.porrapp.config.JwtUtil;
import app.porrapp.model.RefreshToken;
import app.porrapp.model.RefreshTokenFamily;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PasskeyChallengeRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.RefreshTokenFamilyRepository;
import app.porrapp.repository.RefreshTokenRepository;
import app.porrapp.repository.SessionHandoffRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.util.AppTime;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;

/**
 * Sesiones con refresh token opaco y rotatorio.
 * <ul>
 *   <li>Cada inicio de sesión abre una familia. Caduca tras {@link #SESSION_IDLE_TTL} sin usarse: cada
 *       refresco vuelve a contar el plazo, hasta {@link #SESSION_MAX_LIFETIME} desde el inicio de sesión.</li>
 *   <li>Cada refresco gasta el token presentado y entrega otro de la misma familia.</li>
 *   <li>Si llega un token gastado hace menos de {@link #REUSE_GRACE}, es un reintento tras perder
 *       la respuesta (red móvil): se entrega otro token de la misma familia sin revocarla.</li>
 *   <li>Si llega más tarde, pero antes de {@link #LOST_RESPONSE_WINDOW} y sin que nadie haya usado ninguno de los
 *       que se entregaron después, la respuesta se perdió y la cobertura tardó en volver (un túnel, la app cerrada):
 *       se entrega otro y los anteriores sin usar dejan de valer.</li>
 *   <li>En cualquier otro caso, alguien tiene una copia: se revoca la familia, y con ella
 *       tanto al atacante como al usuario legítimo, que tendrá que volver a entrar.</li>
 *   <li>En la base solo está el SHA-256 del token. Con 256 bits aleatorios no hace falta un hash lento.</li>
 * </ul>
 *
 * <p><b>Por qué aceptar el token anterior no deja pasar un robo.</b> Un navegador con el sucesor en su cookie manda el
 * sucesor, no el anterior: que llegue el anterior con el sucesor sin estrenar significa que nadie recibió la
 * respuesta, o que quien lo manda es un ladrón y el dueño aún no ha vuelto a refrescar. No se distinguen en ese
 * momento, pero sí en el siguiente: el sucesor queda anulado, y cuando el dueño lo presente se revoca la familia
 * entera, como antes. Lo que cambia es cuándo se descubre: no al entrar el ladrón, sino en el siguiente refresco del
 * dueño (cada 15 minutos si está usando la app). A cambio, solo sirve el último token gastado de la sesión, durante
 * un día: en cuanto el dueño refresca una vez, todos los anteriores vuelven a ser un robo.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SessionService {

    /** Una sesión que no se usa en este tiempo caduca. Cada refresco lo vuelve a contar. */
    public static final Duration SESSION_IDLE_TTL = Duration.ofDays(90);
    /** Tope de una sesión desde el inicio de sesión, por mucho que se use. */
    public static final Duration SESSION_MAX_LIFETIME = Duration.ofDays(365);
    /**
     * Cuánto se guardan los tokens ya rotados de una sesión viva para detectar su reutilización.
     * Pasado este tiempo, un token rotado es desconocido: no abre nada, pero tampoco revoca.
     */
    static final Duration REUSE_DETECTION_WINDOW = Duration.ofDays(30);
    /**
     * Margen en que un token recién rotado aún se acepta: cubre el reintento cuando se pierde la
     * respuesta del refresco. Un token robado y usado dentro de este margen no se detecta.
     */
    static final Duration REUSE_GRACE = Duration.ofSeconds(30);
    /** Cuánto se acepta el último token gastado si nadie ha usado el que se entregó a cambio. */
    static final Duration LOST_RESPONSE_WINDOW = Duration.ofHours(24);

    private static final Duration ACTIVITY_PRECISION = Duration.ofMinutes(15);
    /** Cada cuánto se vuelve a apuntar el mismo tipo de móvil: basta con saber cuál usa. */
    private static final Duration PHONE_PRECISION = Duration.ofDays(1);
    private static final int REFRESH_TOKEN_BYTES = 32;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final RefreshTokenFamilyRepository familyRepository;
    private final RefreshTokenRepository tokenRepository;
    private final SessionHandoffRepository handoffRepository;
    private final PasskeyChallengeRepository passkeyChallengeRepository;
    private final PushSubscriptionRepository pushSubscriptionRepository;
    private final UserAccountRepository userAccountRepository;
    private final JwtUtil jwtUtil;

    /** Abre una sesión nueva para el usuario. */
    @Transactional
    public SessionTokens start(UserAccount user) {
        Instant now = Instant.now();
        RefreshTokenFamily family = familyRepository.save(RefreshTokenFamily.builder()
                .user(user)
                .createdAt(now)
                .expiresAt(slidingExpiry(now, now))
                .build());
        return issue(family, user, now);
    }

    /**
     * Gasta el refresh token, entrega el siguiente de la misma familia y alarga la sesión
     * ({@link #SESSION_IDLE_TTL}, sin pasar de {@link #SESSION_MAX_LIFETIME}). Vacío si no vale:
     * desconocido, de una sesión cerrada o caducada, o ya gastado y fuera de los dos márgenes de la clase.
     * En el último caso se revoca la familia entera.
     */
    @Transactional
    public Optional<SessionTokens> refresh(String refreshToken) {
        if (refreshToken == null || refreshToken.isBlank()) {
            return Optional.empty();
        }
        String tokenHash = hash(refreshToken);
        Optional<RefreshTokenFamily> locked = lockFamilyOf(tokenHash);
        if (locked.isEmpty()) {
            return Optional.empty();
        }
        RefreshTokenFamily family = locked.get();
        // Se lee con la familia ya bloqueada: si otra petición acaba de rotarlo, aquí se ve.
        RefreshToken token = tokenRepository.findByTokenHash(tokenHash).orElseThrow();
        Instant now = Instant.now();

        if (family.getRevokedAt() != null || !now.isBefore(family.getExpiresAt())) {
            return Optional.empty();
        }
        if (token.getRotatedAt() != null && now.isBefore(token.getRotatedAt().plus(REUSE_GRACE))) {
            log.info("Reintento de refresco dentro del margen (usuario {}, familia {}).",
                    family.getUser().getId(), family.getId());
            return Optional.of(extendAndIssue(family, now));
        }
        if (token.getRotatedAt() != null && now.isBefore(token.getRotatedAt().plus(LOST_RESPONSE_WINDOW))
                && supersedeUnusedSuccessors(token, now)) {
            log.info("Refresco con el token anterior: el siguiente no se ha usado (usuario {}, familia {}).",
                    family.getUser().getId(), family.getId());
            return Optional.of(extendAndIssue(family, now));
        }
        if (token.getRotatedAt() != null) {
            family.setRevokedAt(now);
            log.warn("Reutilización de un refresh token ya rotado (usuario {}, familia {}): se revoca la sesión.",
                    family.getUser().getId(), family.getId());
            return Optional.empty();
        }
        token.setRotatedAt(now);
        return Optional.of(extendAndIssue(family, now));
    }

    /** Apunta si la cuenta entra desde un iPhone o un Android. Un ordenador no cambia nada. */
    @Transactional
    public void recordPhone(UserAccount user, String userAgent) {
        if (userAgent == null) return;
        Instant now = Instant.now();
        Instant stale = now.minus(PHONE_PRECISION);
        if (userAgent.contains("Android")) {
            if (user.getAndroidSeenAt() == null || user.getAndroidSeenAt().isBefore(stale)) {
                userAccountRepository.recordAndroid(user.getId(), now);
            }
        } else if (userAgent.contains("iPhone") || userAgent.contains("iPad")) {
            if (user.getIphoneSeenAt() == null || user.getIphoneSeenAt().isBefore(stale)) {
                userAccountRepository.recordIphone(user.getId(), now);
            }
        }
    }

    /** Guarda la zona horaria del dispositivo si ha cambiado. Una que no se conoce no cambia nada. */
    @Transactional
    public void recordTimeZone(UserAccount user, String timeZone) {
        if (!AppTime.isZone(timeZone) || AppTime.zone(timeZone).equals(user.getZone())) return;
        userAccountRepository.recordTimeZone(user.getId(), timeZone);
    }

    /**
     * Anula los tokens que la sesión entregó después de este, si nadie ha usado ninguno. Los entregados hace menos
     * de {@link #REUSE_GRACE} siguen valiendo: son de otra pestaña que reintenta a la vez, y no se sabe cuál de las
     * dos respuestas se quedará en la cookie. Requiere la familia bloqueada.
     *
     * @return {@code false}, sin tocar nada, si alguno ya se ha usado
     */
    private boolean supersedeUnusedSuccessors(RefreshToken token, Instant now) {
        List<RefreshToken> successors = tokenRepository.findByFamilyIdAndIdGreaterThan(token.getFamilyId(), token.getId());
        if (successors.stream().anyMatch(RefreshToken::wasUsed)) return false;
        successors.stream()
                .filter(successor -> successor.getRotatedAt() == null
                        && !now.isBefore(successor.getCreatedAt().plus(REUSE_GRACE)))
                .forEach(RefreshToken::supersede);
        return true;
    }

    /**
     * Logout: revoca la familia del token y anula el traspaso a la app instalada que estuviera
     * pendiente. Un token desconocido no hace nada.
     */
    @Transactional
    public void end(String refreshToken) {
        if (refreshToken == null || refreshToken.isBlank()) {
            return;
        }
        lockFamilyOf(hash(refreshToken)).ifPresent(family -> {
            if (family.getRevokedAt() == null) {
                family.setRevokedAt(Instant.now());
            }
            handoffRepository.deleteByUserId(family.getUser().getId());
        });
    }

    /**
     * Cierra todas las sesiones de la cuenta, anula su traspaso pendiente y da de baja sus dispositivos de
     * avisos. Se usa cuando cambia la credencial (reset de contraseña, cuenta reclamada por Google o Apple):
     * nada emitido antes debe poder abrir una sesión nueva, y quien hubiera entrado antes no debe seguir
     * recibiendo los avisos. Los dispositivos de su dueño se vuelven a registrar al abrir la app.
     */
    @Transactional
    public void revokeAllOfUser(Long userId) {
        familyRepository.revokeAllOfUser(userId, Instant.now());
        handoffRepository.deleteByUserId(userId);
        pushSubscriptionRepository.deleteAllOfUser(userId);
    }

    /**
     * True si la cuenta tiene alguna sesión viva. El access token no se puede revocar y dura unos
     * minutos más: las acciones que crean una credencial nueva (traspaso, llave de acceso) lo exigen
     * para que un token anterior a un cierre de sesiones no sirva para volver a entrar.
     */
    @Transactional(readOnly = true)
    public boolean hasLiveSession(Long userId) {
        return familyRepository.existsLiveOfUser(userId, Instant.now());
    }

    /**
     * Borra cada noche las sesiones caducadas, que ya no sirven ni para detectar reutilizaciones,
     * los tokens rotados hace más de {@link #REUSE_DETECTION_WINDOW}, los traspasos caducados y los
     * retos de llaves de acceso que nadie completó.
     */
    @Scheduled(cron = "0 15 4 * * *")
    @SchedulerLock(name = "sessionCleanup", lockAtMostFor = "PT30M", lockAtLeastFor = "PT5M")
    @Transactional
    public void purgeExpiredSessions() {
        Instant now = Instant.now();
        int deleted = familyRepository.deleteExpired(now);
        if (deleted > 0) {
            log.info("Borradas {} sesiones caducadas.", deleted);
        }
        tokenRepository.deleteRotatedBefore(now.minus(REUSE_DETECTION_WINDOW));
        handoffRepository.deleteExpired(now);
        passkeyChallengeRepository.deleteExpired(now);
    }

    /** Caducidad tras usar la sesión en {@code now}: el plazo de inactividad, sin pasar del tope. */
    private static Instant slidingExpiry(Instant createdAt, Instant now) {
        Instant idle = now.plus(SESSION_IDLE_TTL);
        Instant max = createdAt.plus(SESSION_MAX_LIFETIME);
        return idle.isBefore(max) ? idle : max;
    }

    /** La familia está bloqueada: nadie más la alarga ni la revoca a la vez. */
    private SessionTokens extendAndIssue(RefreshTokenFamily family, Instant now) {
        family.setExpiresAt(slidingExpiry(family.getCreatedAt(), now));
        return issue(family, family.getUser(), now);
    }

    private SessionTokens issue(RefreshTokenFamily family, UserAccount user, Instant now) {
        markActive(user, now);
        String refreshToken = newRefreshToken();
        tokenRepository.save(RefreshToken.builder()
                .familyId(family.getId())
                .tokenHash(hash(refreshToken))
                .createdAt(now)
                .build());
        String accessToken = jwtUtil.generateAccessToken(user.getId(), user.getGoogleEmail());
        return new SessionTokens(accessToken, refreshToken, family.getExpiresAt(), user);
    }

    /** Como mucho una escritura cada cuarto de hora por usuario: lo que tarda en renovarse la sesión. */
    private static void markActive(UserAccount user, Instant now) {
        Instant last = user.getLastActiveAt();
        if (last == null || last.isBefore(now.minus(ACTIVITY_PRECISION))) {
            user.setLastActiveAt(now);
        }
    }

    /** SELECT ... FOR UPDATE de la familia del token, sin cargar antes el token. */
    private Optional<RefreshTokenFamily> lockFamilyOf(String tokenHash) {
        return tokenRepository.findFamilyIdByTokenHash(tokenHash)
                .flatMap(familyRepository::findByIdForUpdate);
    }

    private static String newRefreshToken() {
        byte[] bytes = new byte[REFRESH_TOKEN_BYTES];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 no disponible", e);
        }
    }

    /**
     * Tokens de una sesión recién abierta o rotada.
     *
     * @param accessToken      JWT de {@link JwtUtil#ACCESS_TOKEN_TTL}
     * @param refreshToken     valor del refresh token; solo viaja en la cookie
     * @param refreshExpiresAt caducidad de la sesión, para el Max-Age de la cookie
     * @param user             usuario de la sesión
     */
    public record SessionTokens(String accessToken, String refreshToken, Instant refreshExpiresAt, UserAccount user) {
    }
}
