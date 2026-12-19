package app.porrapp.service.notification;

import app.porrapp.util.BoundedHttp;
import io.jsonwebtoken.Jwts;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.regex.Pattern;

/**
 * Envía los avisos a la app de Android de Google Play con Firebase Cloud Messaging (API HTTP v1).
 *
 * <p>Dentro de la app, los avisos web los muestra Chrome, que guarda su propia copia del permiso de
 * notificaciones y no se entera de que se han activado en los ajustes del móvil hasta que se
 * reinicia. Con FCM los muestra la propia app, que consulta el permiso de Android al momento.
 *
 * <p>Los dispositivos de la app se guardan en {@code push_subscriptions} como el resto, con el
 * endpoint {@code fcm-token:<token>}: así todos los avisos, las preferencias y los reintentos les
 * llegan sin cambios. {@link WebPushSender} les pasa sus envíos a esta clase.
 *
 * <p>Necesita la cuenta de servicio de Firebase en {@code app.push.fcm-service-account} (el JSON tal
 * cual o en base64). Sin ella no envía nada y la web sigue con los avisos de Chrome.
 */
@Slf4j
@Component
public class FcmSender {

    public static final String ENDPOINT_PREFIX = "fcm-token:";
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_:\\-]{20,4096}");
    private static final Pattern ERROR_CODE = Pattern.compile("\"(?:errorCode|status)\"\\s*:\\s*\"([A-Z_]{1,40})\"");
    private static final String SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
    private static final String DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";

    private final ObjectMapper mapper;
    private final HttpClient http;
    private final String projectId;
    private final String clientEmail;
    private final PrivateKey privateKey;
    private final String tokenUri;

    private String accessToken;
    private Instant accessTokenExpiresAt = Instant.EPOCH;

    @Autowired
    public FcmSender(@Value("${app.push.fcm-service-account:}") String serviceAccount) {
        this(serviceAccount, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
    }

    FcmSender(String serviceAccount, HttpClient http) {
        this.mapper = JsonMapper.builder().build();
        this.http = http;
        String project = null;
        String email = null;
        PrivateKey key = null;
        String uri = DEFAULT_TOKEN_URI;
        if (serviceAccount != null && !serviceAccount.isBlank()) {
            try {
                JsonNode json = mapper.readTree(decode(serviceAccount.trim()));
                project = text(json, "project_id");
                email = text(json, "client_email");
                key = parsePrivateKey(text(json, "private_key"));
                String configuredUri = text(json, "token_uri");
                if (configuredUri != null && configuredUri.startsWith("https://oauth2.googleapis.com/")) {
                    uri = configuredUri;
                }
                if (project == null || email == null) key = null;
            } catch (RuntimeException | java.security.GeneralSecurityException e) {
                log.error("Cuenta de servicio de Firebase no válida: los avisos de la app de Android van por Chrome");
                key = null;
            }
        }
        this.privateKey = key;
        this.projectId = key == null ? null : project;
        this.clientEmail = key == null ? null : email;
        this.tokenUri = uri;
    }

    public boolean isEnabled() {
        return privateKey != null;
    }

    public static boolean isNativeEndpoint(String endpoint) {
        return endpoint != null && endpoint.startsWith(ENDPOINT_PREFIX);
    }

    public static boolean isValidToken(String token) {
        return token != null && TOKEN.matcher(token).matches();
    }

    public static String endpointFor(String token) {
        return ENDPOINT_PREFIX + token;
    }

    /** Envía {@code payload} (el mismo JSON que los avisos web) al dispositivo de {@code endpoint}. */
    public WebPushSender.Result send(String endpoint, String payload, int ttlSeconds) {
        return sendData(endpoint, java.util.Map.of("payload", payload), ttlSeconds);
    }

    /** Envía un mensaje de datos (sin notificación visible) al dispositivo de {@code endpoint}. */
    public WebPushSender.Result sendData(String endpoint, java.util.Map<String, String> data, int ttlSeconds) {
        return post(endpoint, data, ttlSeconds, false);
    }

    /**
     * Pregunta a FCM si el token de {@code endpoint} sigue vivo, sin mandar nada al móvil
     * ({@code validate_only}). {@link WebPushSender.Result#GONE} si Google ya no lo admite.
     */
    public WebPushSender.Result validate(String endpoint) {
        return post(endpoint, java.util.Map.of("comprobacion", "1"), 0, true);
    }

    private WebPushSender.Result post(String endpoint, java.util.Map<String, String> data, int ttlSeconds,
                                      boolean validateOnly) {
        if (!isEnabled()) return WebPushSender.Result.FAILED;
        String token = endpoint.substring(ENDPOINT_PREFIX.length());
        if (!isValidToken(token)) return WebPushSender.Result.GONE;
        try {
            ObjectNode message = mapper.createObjectNode();
            if (validateOnly) message.put("validate_only", true);
            ObjectNode body = message.putObject("message");
            body.put("token", token);
            ObjectNode values = body.putObject("data");
            data.forEach(values::put);
            ObjectNode android = body.putObject("android");
            android.put("priority", "high");
            android.put("ttl", Math.max(0, ttlSeconds) + "s");

            HttpRequest request = HttpRequest.newBuilder(
                            URI.create("https://fcm.googleapis.com/v1/projects/" + projectId + "/messages:send"))
                    .timeout(Duration.ofSeconds(15))
                    .header("Content-Type", "application/json; charset=UTF-8")
                    .header("Authorization", "Bearer " + accessToken())
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(message)))
                    .build();
            HttpResponse<String> response = BoundedHttp.send(http, request, HttpResponse.BodyHandlers.ofString());
            return result(response.statusCode(), response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return WebPushSender.Result.FAILED;
        } catch (Exception e) {
            log.warn("No se pudo enviar el aviso por FCM: {}", e.getMessage());
            return WebPushSender.Result.FAILED;
        }
    }

    WebPushSender.Result result(int status, String body) {
        if (status >= 200 && status < 300) return WebPushSender.Result.SENT;
        String error = body == null ? "" : body;
        // La app se ha desinstalado o el token ha caducado: el dispositivo ya no existe.
        if (status == 404 || error.contains("UNREGISTERED")
                || (status == 400 && error.contains("registration token"))) {
            // Quien llama da de baja el dispositivo; esta línea es el único rastro del motivo.
            log.info("FCM da por caducado un dispositivo ({} {}): se da de baja", status, errorCodes(error));
            return WebPushSender.Result.GONE;
        }
        if (status == 401 || status == 403) {
            synchronized (this) {
                accessTokenExpiresAt = Instant.EPOCH;
            }
            log.error("FCM ha rechazado la cuenta de servicio ({}): revisa app.push.fcm-service-account", status);
            return WebPushSender.Result.FAILED;
        }
        if (status == 400 || status == 413) {
            log.warn("FCM rechazó el aviso con {}: no se reintenta", status);
            return WebPushSender.Result.REJECTED;
        }
        log.warn("FCM respondió {}", status);
        return WebPushSender.Result.FAILED;
    }

    /** Los códigos de error de una respuesta de FCM (p. ej. {@code NOT_FOUND UNREGISTERED}), sin el resto del cuerpo. */
    static String errorCodes(String body) {
        var codes = new java.util.LinkedHashSet<String>();
        var matcher = ERROR_CODE.matcher(body);
        while (matcher.find()) codes.add(matcher.group(1));
        return codes.isEmpty() ? "sin código" : String.join(" ", codes);
    }

    /** Token OAuth de la cuenta de servicio, renovado unos minutos antes de caducar. */
    private synchronized String accessToken() throws Exception {
        Instant now = Instant.now();
        if (accessToken != null && now.isBefore(accessTokenExpiresAt.minusSeconds(300))) return accessToken;
        String assertion = Jwts.builder()
                .issuer(clientEmail)
                .audience().single(tokenUri)
                .claim("scope", SCOPE)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(3600)))
                .signWith(privateKey, Jwts.SIG.RS256)
                .compact();
        String form = "grant_type=" + URLEncoder.encode("urn:ietf:params:oauth:grant-type:jwt-bearer", StandardCharsets.UTF_8)
                + "&assertion=" + URLEncoder.encode(assertion, StandardCharsets.UTF_8);
        HttpRequest request = HttpRequest.newBuilder(URI.create(tokenUri))
                .timeout(Duration.ofSeconds(15))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form))
                .build();
        HttpResponse<String> response = BoundedHttp.send(http, request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new IllegalStateException("Google no ha dado el token de FCM (" + response.statusCode() + ")");
        }
        JsonNode json = mapper.readTree(response.body());
        accessToken = text(json, "access_token");
        if (accessToken == null) throw new IllegalStateException("Respuesta de token de FCM sin access_token");
        accessTokenExpiresAt = now.plusSeconds(json.path("expires_in").asLong(3600));
        return accessToken;
    }

    private static String decode(String value) {
        if (value.startsWith("{")) return value;
        return new String(Base64.getDecoder().decode(value), StandardCharsets.UTF_8);
    }

    private static String text(JsonNode json, String field) {
        JsonNode node = json.get(field);
        return node == null || node.isNull() || node.asString().isBlank() ? null : node.asString();
    }

    static PrivateKey parsePrivateKey(String pem) throws java.security.GeneralSecurityException {
        if (pem == null) throw new java.security.InvalidKeyException("Falta private_key");
        String base64 = pem.replace("-----BEGIN PRIVATE KEY-----", "")
                .replace("-----END PRIVATE KEY-----", "")
                .replaceAll("\\s", "");
        return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(base64)));
    }
}
