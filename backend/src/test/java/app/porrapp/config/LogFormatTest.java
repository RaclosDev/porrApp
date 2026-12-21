package app.porrapp.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.logging.LoggingSystem;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.annotation.Configuration;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * En producción cada línea del log es un JSON que se puede filtrar; en local, texto. En los dos sale el
 * identificador de la petición. Un logback-spring.xml en los recursos anularía el formato de producción.
 */
@ExtendWith(OutputCaptureExtension.class)
class LogFormatTest {

    @Configuration
    static class NoBeans {
    }

    @Test
    void productionLogsJsonAndLocalLogsTextBothWithTheRequestId(CapturedOutput output) {
        // Primero producción: así el resto de los tests se queda con el log de texto.
        JsonNode json = JsonMapper.builder().build().readTree(logged(output, "línea de producción", "prod"));
        assertThat(json.path("message").asString()).isEqualTo("línea de producción");
        assertThat(json.path("log").path("level").asString()).isEqualTo("WARN");
        assertThat(json.path("requestId").asString()).isEqualTo("abc123");

        assertThat(logged(output, "línea local")).doesNotStartWith("{")
                .contains(" WARN ", "[abc123] ", "LogFormatTest");
        LoggerFactory.getLogger(LogFormatTest.class).warn("sin petición");
        assertThat(line(output, "sin petición")).doesNotContain("[] ");
    }

    private static String logged(CapturedOutput output, String message, String... profiles) {
        // Como en un proceso recién arrancado: Boot guarda el formato en una propiedad del sistema.
        System.clearProperty("CONSOLE_LOG_STRUCTURED_FORMAT");
        LoggingSystem.get(LogFormatTest.class.getClassLoader()).cleanUp();
        try (var context = new SpringApplicationBuilder(NoBeans.class).web(WebApplicationType.NONE).profiles(profiles)
                .properties("spring.config.location=file:src/main/resources/").run()) {
            MDC.put(RequestTraceFilter.MDC_REQUEST_ID, "abc123");
            LoggerFactory.getLogger(LogFormatTest.class).warn(message);
            return line(output, message);
        } finally {
            MDC.remove(RequestTraceFilter.MDC_REQUEST_ID);
        }
    }

    private static String line(CapturedOutput output, String message) {
        return output.getOut().lines().filter(line -> line.contains(message)).findFirst().orElseThrow();
    }
}
