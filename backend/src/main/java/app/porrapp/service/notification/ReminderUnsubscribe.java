package app.porrapp.service.notification;

import app.porrapp.config.JwtUtil;
import app.porrapp.repository.UserAccountRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Baja de los recordatorios de predicción desde el propio correo, sin entrar en la cuenta. El enlace lleva el id de
 * la cuenta y su firma: solo el servidor puede hacerlo, y no sirve para nada más. No caduca, porque un correo
 * antiguo también tiene que poder darse de baja.
 */
@Slf4j
@Service
public class ReminderUnsubscribe {

    /** Fuera de {@code /api}: la petición la hace el programa de correo, sin sesión. */
    public static final String PATH = "/baja-avisos";
    private static final String PURPOSE = "baja-recordatorios";

    private final JwtUtil signer;
    private final UserAccountRepository users;
    private final String baseUrl;

    public ReminderUnsubscribe(JwtUtil signer, UserAccountRepository users,
                               @Value("${app.public-base-url:https://porrapp.app}") String baseUrl) {
        this.signer = signer;
        this.users = users;
        this.baseUrl = baseUrl.replaceFirst("/+$", "");
    }

    String link(Long userId) {
        return baseUrl + PATH + "?" + query(userId, "&");
    }

    /** Dirección del formulario de una cuenta ya comprobada: se escribe de nuevo, sin repetir lo recibido. */
    public String formAction(String validAccount) {
        return PATH + "?" + query(Long.parseLong(validAccount), "&amp;");
    }

    private String query(long userId, String separator) {
        return "c=" + userId + separator + "f=" + signer.signature(PURPOSE, String.valueOf(userId));
    }

    /** Si el enlace es de los que manda el servidor. */
    public boolean isValid(String account, String signature) {
        return account != null && signature != null && account.matches("\\d{1,18}")
                && MessageDigest.isEqual(signer.signature(PURPOSE, account).getBytes(StandardCharsets.US_ASCII),
                        signature.getBytes(StandardCharsets.US_ASCII));
    }

    /** Apaga los recordatorios de la cuenta; {@code false} si el enlace no es válido. Repetirlo no cambia nada. */
    @Transactional
    public boolean turnOff(String account, String signature) {
        if (!isValid(account, signature)) return false;
        users.findById(Long.parseLong(account)).filter(user -> user.isMatchRemindersEnabled()).ifPresent(user -> {
            user.setMatchRemindersEnabled(false);
            log.info("El usuario {} desactiva los recordatorios desde el correo", user.getId());
        });
        return true;
    }
}
