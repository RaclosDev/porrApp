package app.porrapp.service.notification;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.Flow;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FcmSenderTest {

    private static final String TOKEN = "dXk3:APA91bFakeTokenForTests_0123456789-abcdef";

    private static String serviceAccount() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair pair = generator.generateKeyPair();
        String pem = "-----BEGIN PRIVATE KEY-----\\n"
                + Base64.getEncoder().encodeToString(pair.getPrivate().getEncoded())
                + "\\n-----END PRIVATE KEY-----\\n";
        return """
                {"type":"service_account","project_id":"porrapp-test",
                 "client_email":"fcm@porrapp-test.iam.gserviceaccount.com",
                 "private_key":"%s","token_uri":"https://oauth2.googleapis.com/token"}
                """.formatted(pem);
    }

    @SuppressWarnings("unchecked")
    private static HttpResponse<String> response(int status, String body) {
        HttpResponse<String> response = mock(HttpResponse.class);
        when(response.statusCode()).thenReturn(status);
        when(response.body()).thenReturn(body);
        return response;
    }

    private static String bodyOf(HttpRequest request) {
        List<ByteBuffer> parts = new ArrayList<>();
        request.bodyPublisher().orElseThrow().subscribe(new Flow.Subscriber<>() {
            public void onSubscribe(Flow.Subscription subscription) { subscription.request(Long.MAX_VALUE); }
            public void onNext(ByteBuffer item) { parts.add(item); }
            public void onError(Throwable throwable) { }
            public void onComplete() { }
        });
        StringBuilder text = new StringBuilder();
        parts.forEach(part -> text.append(StandardCharsets.UTF_8.decode(part)));
        return text.toString();
    }

    @Test
    void asksWhetherATokenIsStillAliveWithoutSendingAnything() throws Exception {
        HttpClient http = mock(HttpClient.class);
        HttpResponse<String> token = response(200, "{\"access_token\":\"ya29.test\",\"expires_in\":3599}");
        HttpResponse<String> alive = response(200, "{\"name\":\"projects/porrapp-test/messages/fake_message_id\"}");
        HttpResponse<String> dead = response(404,
                "{\"error\":{\"status\":\"NOT_FOUND\",\"details\":[{\"errorCode\":\"UNREGISTERED\"}]}}");
        when(http.send(any(HttpRequest.class), org.mockito.ArgumentMatchers.<HttpResponse.BodyHandler<String>>any()))
                .thenReturn(token, alive, dead);
        FcmSender sender = new FcmSender(serviceAccount(), http);

        assertThat(sender.validate(FcmSender.endpointFor(TOKEN))).isEqualTo(WebPushSender.Result.SENT);
        assertThat(sender.validate(FcmSender.endpointFor(TOKEN))).isEqualTo(WebPushSender.Result.GONE);

        ArgumentCaptor<HttpRequest> requests = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http, times(3)).send(requests.capture(), any());
        assertThat(bodyOf(requests.getAllValues().get(1))).contains("\"validate_only\":true")
                .contains("\"token\":\"" + TOKEN + "\"");
    }

    @Test
    void disabledWithoutAServiceAccount() {
        assertThat(new FcmSender("", mock(HttpClient.class)).isEnabled()).isFalse();
        assertThat(new FcmSender("{not json", mock(HttpClient.class)).isEnabled()).isFalse();
        assertThat(new FcmSender("", mock(HttpClient.class)).send("fcm-token:" + TOKEN, "{}", 60))
                .isEqualTo(WebPushSender.Result.FAILED);
    }

    @Test
    void acceptsTheServiceAccountInBase64() throws Exception {
        String encoded = Base64.getEncoder().encodeToString(serviceAccount().getBytes(StandardCharsets.UTF_8));
        assertThat(new FcmSender(encoded, mock(HttpClient.class)).isEnabled()).isTrue();
    }

    @Test
    void sendsTheSamePayloadAsDataWithHighPriorityAndReusesTheAccessToken() throws Exception {
        HttpClient http = mock(HttpClient.class);
        HttpResponse<String> token = response(200, "{\"access_token\":\"ya29.test\",\"expires_in\":3599}");
        HttpResponse<String> sent = response(200, "{\"name\":\"projects/porrapp-test/messages/1\"}");
        when(http.send(any(HttpRequest.class), org.mockito.ArgumentMatchers.<HttpResponse.BodyHandler<String>>any()))
                .thenReturn(token, sent, sent);
        FcmSender sender = new FcmSender(serviceAccount(), http);

        String payload = "{\"title\":\"Hola\",\"url\":\"/jornadas\"}";
        assertThat(sender.send(FcmSender.endpointFor(TOKEN), payload, 300)).isEqualTo(WebPushSender.Result.SENT);
        assertThat(sender.send(FcmSender.endpointFor(TOKEN), payload, 300)).isEqualTo(WebPushSender.Result.SENT);

        ArgumentCaptor<HttpRequest> requests = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http, times(3)).send(requests.capture(), any());
        assertThat(requests.getAllValues().get(0).uri().toString()).isEqualTo("https://oauth2.googleapis.com/token");
        HttpRequest message = requests.getAllValues().get(1);
        assertThat(message.uri().toString())
                .isEqualTo("https://fcm.googleapis.com/v1/projects/porrapp-test/messages:send");
        assertThat(message.headers().firstValue("Authorization")).contains("Bearer ya29.test");
        String body = bodyOf(message);
        assertThat(body).contains("\"token\":\"" + TOKEN + "\"")
                .contains("\"priority\":\"high\"")
                .contains("\"ttl\":\"300s\"")
                .contains("\"payload\":\"{\\\"title\\\":\\\"Hola\\\"");
    }

    @Test
    void mapsFcmErrors() {
        FcmSender sender = new FcmSender("", mock(HttpClient.class));
        assertThat(sender.result(404, "{\"error\":{\"status\":\"NOT_FOUND\"}}")).isEqualTo(WebPushSender.Result.GONE);
        assertThat(FcmSender.errorCodes("{\"error\":{\"code\":404,\"status\":\"NOT_FOUND\","
                + "\"details\":[{\"errorCode\":\"UNREGISTERED\"}]}}")).isEqualTo("NOT_FOUND UNREGISTERED");
        assertThat(FcmSender.errorCodes("")).isEqualTo("sin código");
        assertThat(sender.result(400, "{\"error\":{\"details\":[{\"errorCode\":\"UNREGISTERED\"}]}}"))
                .isEqualTo(WebPushSender.Result.GONE);
        assertThat(sender.result(400, "{\"error\":{\"message\":\"The registration token is not a valid FCM registration token\"}}"))
                .isEqualTo(WebPushSender.Result.GONE);
        assertThat(sender.result(400, "{\"error\":{\"message\":\"Invalid JSON payload\"}}"))
                .isEqualTo(WebPushSender.Result.REJECTED);
        assertThat(sender.result(429, "")).isEqualTo(WebPushSender.Result.FAILED);
        assertThat(sender.result(503, "")).isEqualTo(WebPushSender.Result.FAILED);
        assertThat(sender.result(401, "")).isEqualTo(WebPushSender.Result.FAILED);
    }

    @Test
    void onlyAcceptsFcmTokens() {
        assertThat(FcmSender.isValidToken(TOKEN)).isTrue();
        assertThat(FcmSender.isValidToken("https://evil.example/x")).isFalse();
        assertThat(FcmSender.isValidToken("short")).isFalse();
        assertThat(FcmSender.isNativeEndpoint("fcm-token:" + TOKEN)).isTrue();
        assertThat(FcmSender.isNativeEndpoint("https://fcm.googleapis.com/fcm/send/x")).isFalse();
    }

    @Test
    void webPushSenderHandsAppDevicesToFcm() {
        FcmSender fcm = mock(FcmSender.class);
        when(fcm.send("fcm-token:" + TOKEN, "{}", 60)).thenReturn(WebPushSender.Result.SENT);
        WebPushSender sender = new WebPushSender("", "", "https://porrapp.app");
        sender.useFcm(fcm);

        assertThat(sender.send("fcm-token:" + TOKEN, "fcm", "fcm", "{}", 60)).isEqualTo(WebPushSender.Result.SENT);
    }
}
