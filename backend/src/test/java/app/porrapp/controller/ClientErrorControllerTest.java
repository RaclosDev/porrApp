package app.porrapp.controller;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import io.sentry.SentryEvent;
import io.sentry.SentryLevel;
import io.sentry.Sentry;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.MockedStatic;
import org.slf4j.LoggerFactory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;

class ClientErrorControllerTest {

    private final ClientErrorController controller = new ClientErrorController();

    @Test
    void answersNoContent() {
        var response = controller.report(new ClientErrorController.ClientErrorReport(
                "error", "boom", "at x", "/ligas/3?code=SECRET"), null);

        assertThat(response.getStatusCode().value()).isEqualTo(204);
    }

    @Test
    void cleanRemovesEmailsControlCharactersAndLineBreaks() {
        String cleaned = ClientErrorController.clean("fallo de ana@example.com\r\nINFO falso\u0007", 500, false);

        assertThat(cleaned).isEqualTo("fallo de [email]  INFO falso");
        assertThat(cleaned).doesNotContain("\n", "\r", "@");
    }

    @Test
    void sentryEventGroupsByKindAndMessageWithoutPersonalData() {
        var report = new ClientErrorController.ClientErrorReport(
                "render", "TypeError: x de ana@example.com", "at a\nat b", "/ligas/3?code=SECRET");

        SentryEvent event = ClientErrorController.toSentryEvent(report, "/ligas/3");

        assertThat(event.getLevel()).isEqualTo(SentryLevel.ERROR);
        assertThat(event.getMessage().getMessage()).isEqualTo("TypeError: x de [email]");
        assertThat(event.getFingerprints()).containsExactly("frontend", "render", "TypeError: x de [email]");
        assertThat(event.getTransaction()).isEqualTo("/ligas/3");
        assertThat(event.getTag("source")).isEqualTo("frontend");
        assertThat(event.getExtra("stack")).isEqualTo("at a\nat b");
    }

    @Test
    void removesTheCodesThatOpenALeagueOrATournament() {
        assertThat(ClientErrorController.clean("/join/ABC123", 200, false)).isEqualTo("/join/[código]");
        assertThat(ClientErrorController.clean("Failed to fetch https://porrapp.app/ver/tok-en_1?x=1", 200, false))
                .isEqualTo("Failed to fetch https://porrapp.app/ver/[código]?x=1");
        assertThat(ClientErrorController.clean("/t/0f8fad5b-d9cb-469f-a165-70867728950e", 200, false))
                .isEqualTo("/t/[código]");
        assertThat(ClientErrorController.clean("/torneos/12", 200, false)).isEqualTo("/torneos/12");
        var event = ClientErrorController.toSentryEvent(new ClientErrorController.ClientErrorReport(
                "error", "boom", "at https://porrapp.app/join/ABC123", null), "/join/ABC123");
        assertThat(event.getTransaction()).isEqualTo("/join/[código]");
        assertThat(event.getExtra("stack")).isEqualTo("at https://porrapp.app/join/[código]");
    }

    @Test
    void afterTheHourlyLimitItAnswersTheSameButRegistersNothing() {
        Logger logger = (Logger) LoggerFactory.getLogger(ClientErrorController.class);
        ListAppender<ILoggingEvent> lines = new ListAppender<>();
        lines.start();
        logger.addAppender(lines);
        try {
            for (int i = 0; i < ClientErrorController.MAX_PER_HOUR + 20; i++) {
                assertThat(controller.report(new ClientErrorController.ClientErrorReport("error", "fallo " + i, "", "/"), null)
                        .getStatusCode().value()).isEqualTo(204);
            }
        } finally {
            logger.detachAppender(lines);
        }
        assertThat(lines.list).hasSize(ClientErrorController.MAX_PER_HOUR);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 "
                    + "(compatible; meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))",
            "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) "
                    + "Chrome/159.0.0.0 Safari/537.36",
            // El móvil viejo de pruebas.
            "Mozilla/5.0 (Linux; Android 7.1.2; Aquaris E5 HD) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/101.0.0.0 "
                    + "Mobile Safari/537.36"})
    void crawlerAndTestDeviceErrorsDoNotReachSentry(String userAgent) {
        try (MockedStatic<Sentry> sentry = mockStatic(Sentry.class)) {
            controller.report(new ClientErrorController.ClientErrorReport("error", "boom", "", "/login"), userAgent);

            sentry.verify(() -> Sentry.captureEvent(any(SentryEvent.class)), never());
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 "
                    + "Mobile Safari/537.36",
            ""})
    void userErrorsReachSentry(String userAgent) {
        try (MockedStatic<Sentry> sentry = mockStatic(Sentry.class)) {
            controller.report(new ClientErrorController.ClientErrorReport("error", "boom", "", "/login"), userAgent);

            sentry.verify(() -> Sentry.captureEvent(any(SentryEvent.class)));
        }
    }

    @Test
    void cleanTruncatesLongValuesAndMarksStackLines() {
        assertThat(ClientErrorController.clean("a".repeat(600), 500, false)).hasSize(501).endsWith("…");
        assertThat(ClientErrorController.clean("uno\ndos", 100, true)).isEqualTo("uno ⏎ dos");
        assertThat(ClientErrorController.clean(null, 100, false)).isEqualTo("-");
    }
}
