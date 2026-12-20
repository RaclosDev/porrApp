package app.porrapp.service.notification;

import app.porrapp.model.MatchReminderSent;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MatchReminderSentRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.account.ReminderEmails;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;

/**
 * Manda por correo el recordatorio de predicción a quien no tiene ningún dispositivo que reciba avisos.
 *
 * <p>Sin esto, el recordatorio de esas personas se descartaba sin dejar rastro: quien había denegado las
 * notificaciones, quien usa un navegador que no las admite o quien había perdido su dispositivo no se
 * enteraba de que le faltaba predecir. Un correo molesta más que una notificación, así que hay un tope
 * por persona: como mucho uno cada {@link #PAUSE}.
 */
@Component
public class ReminderEmailChannel {

    /** Menos de un día, para que el de mañana a la misma hora sí salga. */
    static final Duration PAUSE = Duration.ofHours(20);

    private final EmailSender emailSender;
    private final MatchReminderSentRepository reminders;
    private final UserAccountRepository users;
    private final String baseUrl;

    public ReminderEmailChannel(EmailSender emailSender, MatchReminderSentRepository reminders,
                                UserAccountRepository users,
                                @Value("${app.public-base-url:https://porrapp.app}") String baseUrl) {
        this.emailSender = emailSender;
        this.reminders = reminders;
        this.users = users;
        this.baseUrl = baseUrl.replaceFirst("/+$", "");
    }

    /**
     * @return si el correo ha salido; {@code false} sin proveedor de correo, si ya se le mandó uno hace poco
     *         o si la cuenta no tiene dirección
     */
    public boolean remind(Long userId, PushMessage message, Instant now) {
        if (!emailSender.enabled()) return false;
        if (reminders.existsForUserByChannelSince(userId, MatchReminderSent.EMAIL, now.minus(PAUSE))) return false;
        UserAccount user = users.findById(userId).orElse(null);
        if (user == null || user.getGoogleEmail() == null || user.getGoogleEmail().isBlank()) return false;
        emailSender.send(ReminderEmails.predictionReminder(user.getGoogleEmail(), user.getParticipantName(),
                message.title(), message.body(), baseUrl + message.url(), baseUrl));
        return true;
    }
}
