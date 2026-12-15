package app.porrapp.service.account;

import app.porrapp.service.account.GoogleCredentialVerifier.GoogleIdentity;
import com.sun.net.httpserver.HttpServer;
import io.jsonwebtoken.Jwts;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.Certificate;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * La descarga de certificados de Google usa tiempos explícitos y cortos, y la verificación sigue
 * exigiendo firma, emisor, audiencia y caducidad (se prueba contra un servidor local de certificados).
 */
class GoogleCredentialVerifierTransportTest {

    private static final String CLIENT_ID = "client-id.apps.googleusercontent.com";

    private static PrivateKey privateKey;
    private static PrivateKey otherPrivateKey;
    private static String certsJson;

    private HttpServer server;
    private final CountDownLatch release = new CountDownLatch(1);
    private volatile boolean stall;

    @BeforeAll
    static void keys(@TempDir Path dir) throws Exception {
        KeyStore first = generate(dir, "uno");
        privateKey = (PrivateKey) first.getKey("k", "changeit".toCharArray());
        Certificate certificate = first.getCertificate("k");
        KeyStore second = generate(dir, "dos");
        otherPrivateKey = (PrivateKey) second.getKey("k", "changeit".toCharArray());
        String pem = "-----BEGIN CERTIFICATE-----\n"
                + Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.US_ASCII)).encodeToString(certificate.getEncoded())
                + "\n-----END CERTIFICATE-----\n";
        certsJson = "{\"kid-1\":\"" + pem.replace("\n", "\\n") + "\"}";
    }

    /** Par de claves RSA con certificado autofirmado, generado con el keytool del propio JDK. */
    private static KeyStore generate(Path dir, String name) throws Exception {
        Path file = dir.resolve(name + ".p12");
        String keytool = Path.of(System.getProperty("java.home"), "bin", "keytool").toString();
        Process process = new ProcessBuilder(keytool, "-genkeypair", "-alias", "k", "-keyalg", "RSA", "-keysize", "2048",
                "-dname", "CN=test", "-validity", "2", "-storetype", "PKCS12", "-keystore", file.toString(),
                "-storepass", "changeit", "-keypass", "changeit")
                .redirectErrorStream(true).start();
        process.getInputStream().readAllBytes();
        assertThat(process.waitFor()).isZero();
        KeyStore store = KeyStore.getInstance("PKCS12");
        try (var in = Files.newInputStream(file)) {
            store.load(in, "changeit".toCharArray());
        }
        return store;
    }

    @BeforeEach
    void startServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/certs", exchange -> {
            if (stall) {
                // Contesta las cabeceras y se calla: el caso que dejaba la conexión de la BD colgada.
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, 10_000);
                OutputStream out = exchange.getResponseBody();
                out.write("{".getBytes(StandardCharsets.UTF_8));
                out.flush();
                try {
                    release.await(30, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                exchange.close();
                return;
            }
            byte[] body = certsJson.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        });
        server.start();
    }

    @AfterEach
    void stopServer() {
        release.countDown();
        server.stop(0);
    }

    private GoogleCredentialVerifier verifier(Duration connect, Duration total) {
        String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/certs";
        return new GoogleCredentialVerifier(CLIENT_ID, new BoundedGoogleTransport(connect, total), url);
    }

    private static String token(PrivateKey key, String audience, Instant expires) {
        return Jwts.builder()
                .issuer("https://accounts.google.com")
                .audience().add(audience).and()
                .subject("google-sub-1")
                .claim("email", "ana@test.com")
                .claim("email_verified", true)
                .claim("name", "Ana")
                .issuedAt(Date.from(Instant.now().minusSeconds(60)))
                .expiration(Date.from(expires))
                .signWith(key, Jwts.SIG.RS256)
                .compact();
    }

    @Test
    void aWellSignedTokenIsAcceptedThroughTheBoundedTransport() {
        GoogleIdentity identity = verifier(Duration.ofSeconds(5), Duration.ofSeconds(5))
                .verify(token(privateKey, CLIENT_ID, Instant.now().plusSeconds(3600)));

        assertThat(identity.subject()).isEqualTo("google-sub-1");
        assertThat(identity.email()).isEqualTo("ana@test.com");
        assertThat(identity.emailVerified()).isTrue();
        assertThat(identity.name()).isEqualTo("Ana");
    }

    @Test
    void aTokenSignedWithAnotherKeyIsStillRejected() {
        GoogleCredentialVerifier verifier = verifier(Duration.ofSeconds(5), Duration.ofSeconds(5));

        assertUnauthorized(() -> verifier.verify(token(otherPrivateKey, CLIENT_ID, Instant.now().plusSeconds(3600))));
    }

    @Test
    void aTokenForAnotherAudienceOrExpiredIsStillRejected() {
        GoogleCredentialVerifier verifier = verifier(Duration.ofSeconds(5), Duration.ofSeconds(5));

        assertUnauthorized(() -> verifier.verify(token(privateKey, "otra-app", Instant.now().plusSeconds(3600))));
        assertUnauthorized(() -> verifier.verify(token(privateKey, CLIENT_ID, Instant.now().minusSeconds(3600))));
    }

    @Test
    void certificatesThatStopArrivingAreCutAtTheTotalTimeAndTheLoginIsRejected() {
        stall = true;
        GoogleCredentialVerifier verifier = verifier(Duration.ofSeconds(1), Duration.ofSeconds(1));
        String token = token(privateKey, CLIENT_ID, Instant.now().plusSeconds(3600));
        long start = System.nanoTime();

        assertUnauthorized(() -> verifier.verify(token));

        long elapsedMs = Duration.ofNanos(System.nanoTime() - start).toMillis();
        assertThat(elapsedMs).isBetween(900L, 5_000L);
    }

    @Test
    void theDefaultTimesAreShortAndExplicitInsteadOfTheLibraryOnes() {
        assertThat(BoundedGoogleTransport.CONNECT_TIMEOUT).isEqualTo(Duration.ofSeconds(5));
        assertThat(BoundedGoogleTransport.TOTAL_TIMEOUT).isEqualTo(Duration.ofSeconds(5));
    }

    private static void assertUnauthorized(org.assertj.core.api.ThrowableAssert.ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
    }
}
