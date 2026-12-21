package app.porrapp.service.admin;

import app.porrapp.util.BoundedHttp;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Optional;

/**
 * Pregunta a GitHub cuándo salió bien por última vez la copia diaria de la base de datos
 * ({@code .github/workflows/db-backup.yml}). El repositorio es público: no hace falta credencial.
 */
@Component
public class BackupStatusReader {

    private static final Duration TIMEOUT = Duration.ofSeconds(5);

    private final String runsUrl;
    private final ObjectMapper objectMapper;
    private final HttpClient client;

    @Autowired
    public BackupStatusReader(@Value("${app.backup.runs-url:}") String runsUrl, ObjectMapper objectMapper) {
        this(runsUrl, objectMapper, HttpClient.newBuilder().connectTimeout(TIMEOUT).build());
    }

    BackupStatusReader(String runsUrl, ObjectMapper objectMapper, HttpClient client) {
        this.runsUrl = runsUrl == null ? "" : runsUrl.trim();
        this.objectMapper = objectMapper;
        this.client = client;
    }

    /** Sin dirección configurada no se comprueba. */
    public boolean enabled() {
        return !runsUrl.isEmpty();
    }

    /**
     * Cuándo empezó la última copia correcta; vacío si GitHub no conserva ninguna.
     *
     * @throws IOException si GitHub no contesta o no da una respuesta que se entienda: no se sabe nada de la copia
     */
    public Optional<Instant> lastSuccess() throws IOException {
        HttpRequest request = HttpRequest.newBuilder(URI.create(runsUrl))
                .timeout(TIMEOUT)
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "backup-check")
                .GET()
                .build();
        try {
            HttpResponse<String> response = BoundedHttp.send(client, request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw new IOException("GitHub respondió " + response.statusCode());
            JsonNode runs = objectMapper.readTree(response.body()).path("workflow_runs");
            if (!runs.isArray()) throw new IOException("Respuesta de GitHub sin ejecuciones");
            if (runs.isEmpty()) return Optional.empty();
            return Optional.of(Instant.parse(runs.get(0).path("run_started_at").asString("")));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Consulta a GitHub interrumpida", e);
        } catch (JacksonException | DateTimeParseException e) {
            throw new IOException("Respuesta de GitHub ilegible", e);
        }
    }
}
