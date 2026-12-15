package app.porrapp.config;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.HandlerMapping;

import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

class RequestTraceFilterTest {

    private final ListAppender<ILoggingEvent> logged = new ListAppender<>();
    private final Logger logger = (Logger) LoggerFactory.getLogger(RequestTraceFilter.class);

    @BeforeEach
    void capture() {
        logged.start();
        logger.addAppender(logged);
    }

    @AfterEach
    void release() {
        logger.detachAppender(logged);
    }

    @Test
    void cadaPeticionLlevaUnIdentificadorEnElLogYEnLaRespuesta() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/groups/7");
        request.addHeader(RequestTraceFilter.HEADER, "lo-que-mande-el-cliente\nINFO falso");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> duringRequest = new AtomicReference<>();
        FilterChain chain = (req, res) -> duringRequest.set(MDC.get(RequestTraceFilter.MDC_REQUEST_ID));

        new RequestTraceFilter(1000).doFilter(request, response, chain);

        String id = response.getHeader(RequestTraceFilter.HEADER);
        assertThat(id).matches("[0-9a-f]{12}").isEqualTo(duringRequest.get());
        assertThat(MDC.get(RequestTraceFilter.MDC_REQUEST_ID)).isNull();
        assertThat(logged.list).isEmpty();
    }

    @Test
    void unaPeticionLentaDejaSuRutaEnPlantillaSuEstadoYSuTiempo() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/api/join/CODIGO-SECRETO");
        request.setAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE, "/api/join/{code}");
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = (req, res) -> ((MockHttpServletResponse) res).setStatus(409);

        new RequestTraceFilter(0).doFilter(request, response, chain);

        assertThat(logged.list).hasSize(1);
        String line = logged.list.get(0).getFormattedMessage();
        assertThat(line).startsWith("Petición lenta: PUT /api/join/{code} -> 409 en ").endsWith(" ms");
        assertThat(line).doesNotContain("CODIGO-SECRETO");
        assertThat(logged.list.get(0).getMDCPropertyMap()).containsKey(RequestTraceFilter.MDC_REQUEST_ID);
    }

    @Test
    void lasPeticionesDeArchivosNoSeApuntanAunqueTarden() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/assets/index.js");

        new RequestTraceFilter(0).doFilter(request, new MockHttpServletResponse(), (req, res) -> { });

        assertThat(logged.list).isEmpty();
    }
}
