package app.porrapp.util;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** El tiempo de la petición acota también el cuerpo: un servidor que se calla tras las cabeceras no cuelga la llamada. */
class BoundedHttpTest {

    private HttpServer server;
    private final CountDownLatch release = new CountDownLatch(1);
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(2)).build();

    @BeforeEach
    void startServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/ok", exchange -> {
            byte[] body = "hola".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        });
        // Contesta las cabeceras con 1000 bytes anunciados, manda 5 y se calla.
        server.createContext("/stalls", exchange -> {
            exchange.sendResponseHeaders(200, 1000);
            OutputStream out = exchange.getResponseBody();
            out.write("hola\n".getBytes(StandardCharsets.UTF_8));
            out.flush();
            try {
                release.await(30, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stopServer() {
        release.countDown();
        server.stop(0);
        client.close();
    }

    private HttpRequest request(String path, Duration timeout) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + server.getAddress().getPort() + path))
                .timeout(timeout).GET().build();
    }

    @Test
    void aBodyThatStopsArrivingIsCutAtTheRequestTimeAndFailsAsAnIoException() {
        // Sin el límite total, timeout() solo cubre las cabeceras y esta llamada seguiría esperando.
        HttpRequest request = request("/stalls", Duration.ofSeconds(2));
        long start = System.nanoTime();

        assertThatThrownBy(() -> BoundedHttp.send(client, request, HttpResponse.BodyHandlers.ofString()))
                .isInstanceOf(HttpTimeoutException.class);

        long elapsedMs = Duration.ofNanos(System.nanoTime() - start).toMillis();
        assertThat(elapsedMs).isBetween(1_800L, 6_000L);
    }

    @Test
    void theSameCallWithoutTheLimitStaysWaitingPastTheRequestTime() {
        HttpRequest request = request("/stalls", Duration.ofSeconds(1));
        var pending = client.sendAsync(request, HttpResponse.BodyHandlers.ofString());

        assertThatThrownBy(() -> pending.get(3, TimeUnit.SECONDS)).isInstanceOf(java.util.concurrent.TimeoutException.class);
        pending.cancel(true);
    }

    @Test
    void discardingHandlersAreBoundedToo() {
        HttpRequest request = request("/stalls", Duration.ofSeconds(1));

        assertThatThrownBy(() -> BoundedHttp.send(client, request, HttpResponse.BodyHandlers.discarding()))
                .isInstanceOf(HttpTimeoutException.class);
    }

    @Test
    void asyncCallsAreCutToo() {
        HttpRequest request = request("/stalls", Duration.ofSeconds(1));
        var pending = client.sendAsync(request, BoundedHttp.within(request, HttpResponse.BodyHandlers.ofString()));

        assertThatThrownBy(() -> pending.get(5, TimeUnit.SECONDS))
                .isInstanceOf(ExecutionException.class)
                .hasRootCauseInstanceOf(HttpTimeoutException.class);
    }

    @Test
    void aNormalResponseArrivesWholeAndUnchanged() throws Exception {
        HttpResponse<String> response = BoundedHttp.send(client, request("/ok", Duration.ofSeconds(2)),
                HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body()).isEqualTo("hola");
    }

    @Test
    void bytesAreReturnedForByteArrayHandlersToo() throws Exception {
        HttpResponse<byte[]> response = BoundedHttp.send(client, request("/ok", Duration.ofSeconds(2)),
                HttpResponse.BodyHandlers.ofByteArray());

        assertThat(new String(response.body(), StandardCharsets.UTF_8)).isEqualTo("hola");
    }
}
