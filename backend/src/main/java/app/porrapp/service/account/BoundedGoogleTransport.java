package app.porrapp.service.account;

import app.porrapp.util.BoundedHttp;
import com.google.api.client.http.HttpTransport;
import com.google.api.client.http.LowLevelHttpRequest;
import com.google.api.client.http.LowLevelHttpResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Transporte de la biblioteca de Google para descargar sus certificados, con tiempos explícitos.
 * <p>
 * El {@code NetHttpTransport} de la biblioteca deja 20 s de conexión y 20 s de lectura por defecto (hasta
 * 40 s), y la biblioteca no permite cambiarlos al verificar un token. Este transporte, solo de lectura
 * (GET), usa {@code java.net.http} con {@link BoundedHttp}: conexión y respuesta completa tienen un tiempo
 * fijo, como la descarga de claves de Apple.
 * </p>
 */
final class BoundedGoogleTransport extends HttpTransport {

    /** Como la descarga de claves de Apple. */
    static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);
    static final Duration TOTAL_TIMEOUT = Duration.ofSeconds(5);

    private final HttpClient client;
    private final Duration total;

    BoundedGoogleTransport() {
        this(CONNECT_TIMEOUT, TOTAL_TIMEOUT);
    }

    BoundedGoogleTransport(Duration connectTimeout, Duration total) {
        this.client = HttpClient.newBuilder().connectTimeout(connectTimeout).build();
        this.total = total;
    }

    @Override
    public boolean supportsMethod(String method) {
        return "GET".equals(method);
    }

    @Override
    protected LowLevelHttpRequest buildRequest(String method, String url) {
        if (!supportsMethod(method)) throw new IllegalArgumentException("Solo se admite GET: " + method);
        return new Request(URI.create(url));
    }

    @Override
    public void shutdown() {
        client.close();
    }

    private final class Request extends LowLevelHttpRequest {

        private final HttpRequest.Builder builder;

        Request(URI uri) {
            this.builder = HttpRequest.newBuilder(uri).timeout(total).GET();
        }

        @Override
        public void addHeader(String name, String value) {
            try {
                builder.header(name, value);
            } catch (IllegalArgumentException restricted) {
                // Cabeceras que java.net.http pone él (Host, Connection...): no se copian.
            }
        }

        @Override
        public LowLevelHttpResponse execute() throws IOException {
            try {
                return new Response(BoundedHttp.send(client, builder.build(), HttpResponse.BodyHandlers.ofByteArray()));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException("Interrumpido al descargar los certificados de Google", e);
            }
        }
    }

    private static final class Response extends LowLevelHttpResponse {

        private final HttpResponse<byte[]> response;
        private final List<Map.Entry<String, String>> headers = new ArrayList<>();

        Response(HttpResponse<byte[]> response) {
            this.response = response;
            response.headers().map().forEach((name, values) -> values.forEach(value -> headers.add(Map.entry(name, value))));
        }

        @Override
        public InputStream getContent() {
            return new ByteArrayInputStream(response.body());
        }

        @Override
        public String getContentEncoding() {
            return response.headers().firstValue("content-encoding").orElse(null);
        }

        @Override
        public long getContentLength() {
            return response.body().length;
        }

        @Override
        public String getContentType() {
            return response.headers().firstValue("content-type").orElse(null);
        }

        @Override
        public String getStatusLine() {
            return "HTTP/1.1 " + response.statusCode();
        }

        @Override
        public int getStatusCode() {
            return response.statusCode();
        }

        @Override
        public String getReasonPhrase() {
            return null;
        }

        @Override
        public int getHeaderCount() {
            return headers.size();
        }

        @Override
        public String getHeaderName(int index) {
            return headers.get(index).getKey();
        }

        @Override
        public String getHeaderValue(int index) {
            return headers.get(index).getValue();
        }
    }
}
