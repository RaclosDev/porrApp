package app.porrapp.service.account;

import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.http.HttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.security.GeneralSecurityException;
import java.util.List;

/** Verifica el ID token de Google Identity Services (firma, emisor, audiencia y caducidad). */
@Component
@Slf4j
public class GoogleCredentialVerifier {

    private final GoogleIdTokenVerifier verifier;

    /** Los certificados se descargan con tiempos fijos (conexión y respuesta completa), no los 40 s de la biblioteca. */
    @Autowired
    public GoogleCredentialVerifier(@Value("${google.client.id}") String googleClientId) {
        this(googleClientId, new BoundedGoogleTransport(), null);
    }

    /** {@code certsUrl} null usa la dirección de certificados de Google. */
    GoogleCredentialVerifier(String googleClientId, HttpTransport transport, String certsUrl) {
        GoogleIdTokenVerifier.Builder builder = new GoogleIdTokenVerifier.Builder(transport, new GsonFactory())
                .setAudience(List.of(googleClientId));
        if (certsUrl != null) builder.setPublicCertsEncodedUrl(certsUrl);
        this.verifier = builder.build();
    }

    /** Datos de la cuenta de Google, o 401 si el token no es válido. */
    public GoogleIdentity verify(String credential) {
        GoogleIdToken idToken;
        try {
            idToken = verifier.verify(credential);
        } catch (GeneralSecurityException | IOException | IllegalArgumentException e) {
            log.warn("No se pudo verificar el token de Google: {}", e.getMessage());
            idToken = null;
        }
        if (idToken == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Token de Google inválido");
        }
        GoogleIdToken.Payload payload = idToken.getPayload();
        return new GoogleIdentity(payload.getSubject(), payload.getEmail(),
                Boolean.TRUE.equals(payload.getEmailVerified()), (String) payload.get("name"));
    }

    /**
     * @param subject       claim "sub": identificador estable de la cuenta
     * @param email         email actual de la cuenta
     * @param emailVerified si Google ha verificado ese email
     * @param name          nombre de la cuenta, o null
     */
    public record GoogleIdentity(String subject, String email, boolean emailVerified, String name) {
    }
}
