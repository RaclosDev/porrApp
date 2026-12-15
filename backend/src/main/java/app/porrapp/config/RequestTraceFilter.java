package app.porrapp.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerMapping;

import java.io.IOException;
import java.util.HexFormat;
import java.util.concurrent.ThreadLocalRandom;

/**
 * Da a cada petición un identificador que se puede seguir: va en el MDC ({@code requestId}), así que
 * sale en cada línea de log de esa petición, y vuelve al cliente en {@code X-Request-Id}. Una petición
 * a la API que tarda más del umbral deja además una línea con su ruta, su estado y lo que ha tardado.
 *
 * <p>El identificador se genera siempre aquí: uno que llegase del cliente acabaría escrito en el log.
 * De la ruta se apunta la plantilla ({@code /api/groups/{id}}), nunca la dirección con sus códigos o
 * identificadores.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 1)
@Slf4j
public class RequestTraceFilter extends OncePerRequestFilter {

    static final String MDC_REQUEST_ID = "requestId";
    static final String HEADER = "X-Request-Id";

    private final long slowMillis;

    public RequestTraceFilter(@Value("${app.requests.slow-ms:1000}") long slowMillis) {
        this.slowMillis = slowMillis;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        byte[] random = new byte[6];
        ThreadLocalRandom.current().nextBytes(random);
        String requestId = HexFormat.of().formatHex(random);
        MDC.put(MDC_REQUEST_ID, requestId);
        response.setHeader(HEADER, requestId);
        long started = System.nanoTime();
        try {
            chain.doFilter(request, response);
        } finally {
            long millis = (System.nanoTime() - started) / 1_000_000;
            if (millis >= slowMillis && request.getRequestURI().startsWith("/api/")) {
                Object route = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
                log.warn("Petición lenta: {} {} -> {} en {} ms", request.getMethod(),
                        route != null ? route : "(sin ruta)", response.getStatus(), millis);
            }
            MDC.remove(MDC_REQUEST_ID);
        }
    }
}
