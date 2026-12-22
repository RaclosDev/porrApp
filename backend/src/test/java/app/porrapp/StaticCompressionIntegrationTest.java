package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * La compresión la hace Tomcat y solo se ve con el servidor de verdad: el modelo 3D del crupier
 * (`application/octet-stream`, que el borde de Railway no comprime) tiene que salir en gzip.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=static-compression-test-secret-0123456789-abcdefgh")
@Testcontainers(disabledWithoutDocker = true)
class StaticCompressionIntegrationTest {
    @Container @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
            .withTmpFs(java.util.Map.of("/var/lib/postgresql/data", "rw"))
            .withCommand("postgres", "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off");

    @MockitoBean DataInitializer dataInitializer;
    @MockitoBean SyncService syncService;
    @MockitoBean TopScorerService topScorerService;
    @LocalServerPort int port;
    private final HttpClient http = HttpClient.newHttpClient();

    @Test
    void the3dModelIsServedCompressedAndStillRevalidates() throws Exception {
        var first = get("/prueba-modelo.glb", "Accept-Encoding", "gzip");
        assertThat(first.statusCode()).isEqualTo(200);
        assertThat(first.headers().firstValue("Content-Encoding")).contains("gzip");
        assertThat(first.body().length).isLessThan(1024);
        String etag = first.headers().firstValue("ETag").orElseThrow();
        assertThat(etag).startsWith("W/\"");

        // Sin cambios, el navegador recibe un 304 y no lo vuelve a bajar.
        assertThat(get("/prueba-modelo.glb", "If-None-Match", etag).statusCode()).isEqualTo(304);
    }

    /** Spring sirve los .js como text/javascript: sin él en la lista salían enteros (3 veces más). */
    @Test
    void javaScriptIsServedCompressed() throws Exception {
        var response = get("/assets/prueba-script.js", "Accept-Encoding", "gzip");
        assertThat(response.headers().firstValue("Content-Type").orElseThrow()).startsWith("text/javascript");
        assertThat(response.headers().firstValue("Content-Encoding")).contains("gzip");
    }

    @Test
    void otherStaticFilesKeepTheirStrongEtag() throws Exception {
        var response = get("/prueba-validadores.txt", "Accept-Encoding", "gzip");
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.headers().firstValue("ETag").orElseThrow()).startsWith("\"");
    }

    private HttpResponse<byte[]> get(String path, String header, String value) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header(header, value)
                .GET();
        return http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
    }
}
