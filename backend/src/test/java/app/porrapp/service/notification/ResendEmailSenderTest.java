package app.porrapp.service.notification;

import app.porrapp.service.notification.EmailSender.Email;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.net.http.HttpClient;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Cuerpo que se manda a Resend y qué pasa sin clave. */
class ResendEmailSenderTest {

    private final ObjectMapper mapper = JsonMapper.builder().build();
    private final Email email = new Email("ana@test.com", "Asunto", "Texto", "<p>Texto</p>");

    @Test
    void theBodyHasSenderRecipientAndBothVersions() {
        ResendEmailSender sender = new ResendEmailSender("re_clave", "PorrApp <hola@porrapp.app>", mapper,
                HttpClient.newHttpClient());

        JsonNode body = mapper.readTree(sender.body(email));

        assertThat(sender.enabled()).isTrue();
        assertThat(body.get("from").asString()).isEqualTo("PorrApp <hola@porrapp.app>");
        assertThat(body.get("to").get(0).asString()).isEqualTo("ana@test.com");
        assertThat(body.get("subject").asString()).isEqualTo("Asunto");
        assertThat(body.get("text").asString()).isEqualTo("Texto");
        assertThat(body.get("html").asString()).isEqualTo("<p>Texto</p>");
    }

    @Test
    void onlyAnEmailWithAnUnsubscribeLinkCarriesTheOneClickHeaders() {
        ResendEmailSender sender = new ResendEmailSender("re_clave", "PorrApp <hola@porrapp.app>", mapper,
                HttpClient.newHttpClient());

        assertThat(mapper.readTree(sender.body(email)).has("headers")).isFalse();
        JsonNode headers = mapper.readTree(sender.body(email.withUnsubscribeLink("https://porrapp.test/baja"))).get("headers");
        assertThat(headers.get("List-Unsubscribe").asString()).isEqualTo("<https://porrapp.test/baja>");
        assertThat(headers.get("List-Unsubscribe-Post").asString()).isEqualTo("List-Unsubscribe=One-Click");
    }

    @Test
    @SuppressWarnings("unchecked")
    void waitingForTheAnswerTellsWhetherResendAcceptedIt() throws Exception {
        HttpClient client = mock(HttpClient.class);
        HttpResponse<String> response = mock(HttpResponse.class);
        when(client.<String>send(any(), any())).thenReturn(response);
        when(response.statusCode()).thenReturn(200, 429);
        ResendEmailSender sender = new ResendEmailSender("re_clave", "PorrApp <hola@porrapp.app>", mapper, client);

        assertThat(sender.sendAndWait(email)).isTrue();
        assertThat(sender.sendAndWait(email)).isFalse();
        when(client.<String>send(any(), any())).thenThrow(new java.io.IOException("sin red"));
        assertThat(sender.sendAndWait(email)).isFalse();
    }

    @Test
    void withoutAKeyItIsOffAndSendsNothing() {
        ResendEmailSender sender = new ResendEmailSender("  ", "PorrApp <hola@porrapp.app>", mapper, null);

        assertThat(sender.enabled()).isFalse();
        assertThat(sender.sendAndWait(email)).isFalse();
        sender.send(email); // Sin cliente HTTP: fallaría si intentara mandarlo.
    }

    @Test
    void theEmailContentIsNotLogged() {
        assertThat(email.toString()).doesNotContain("Texto").contains("Asunto");
    }
}
