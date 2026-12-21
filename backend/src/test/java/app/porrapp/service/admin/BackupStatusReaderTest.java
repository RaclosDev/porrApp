package app.porrapp.service.admin;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Lee la última copia correcta de la respuesta de GitHub; lo que no entiende es un fallo, no «no hay copia». */
class BackupStatusReaderTest {
    private HttpServer server;
    private volatile int status = 200;
    private volatile String body = "";

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/runs", exchange -> {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private BackupStatusReader reader() {
        return new BackupStatusReader("http://127.0.0.1:" + server.getAddress().getPort() + "/runs",
                JsonMapper.builder().build());
    }

    @Test
    void readsWhenTheLastGoodBackupStarted() throws Exception {
        body = """
                {"total_count":1,"workflow_runs":[{"id":1,"conclusion":"success","run_started_at":"2026-12-21T21:08:03Z"}]}
                """;
        assertThat(reader().enabled()).isTrue();
        assertThat(reader().lastSuccess()).contains(Instant.parse("2026-12-21T21:08:03Z"));

        body = "{\"total_count\":0,\"workflow_runs\":[]}";
        assertThat(reader().lastSuccess()).isEmpty();
    }

    @Test
    void anAnswerItCannotReadIsAFailure() {
        status = 403;
        body = "{\"message\":\"API rate limit exceeded\"}";
        assertThatThrownBy(() -> reader().lastSuccess()).isInstanceOf(IOException.class).hasMessageContaining("403");

        status = 200;
        assertThatThrownBy(() -> reader().lastSuccess()).isInstanceOf(IOException.class);
        body = "<html>";
        assertThatThrownBy(() -> reader().lastSuccess()).isInstanceOf(IOException.class);
        body = "{\"workflow_runs\":[{\"id\":1}]}";
        assertThatThrownBy(() -> reader().lastSuccess()).isInstanceOf(IOException.class);
    }

    @Test
    void withoutAnAddressItIsOff() {
        assertThat(new BackupStatusReader(" ", JsonMapper.builder().build()).enabled()).isFalse();
    }
}
