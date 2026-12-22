package app.porrapp.service.account;

import app.porrapp.service.notification.EmailSender;
import app.porrapp.util.KeyedLimiter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;

/**
 * Topes de los correos de la cuenta (código de registro, «ya tienes cuenta», «entra con Google», enlace para cambiar
 * la contraseña), además del límite general de peticiones por IP:
 * <ul>
 *   <li>uno por email y minuto, para que nadie pueda llenarle el buzón a otro;</li>
 *   <li>unos cuantos por IP y hora, para que un solo origen no agote los de todos;</li>
 *   <li>un máximo por hora entre todos, que protege el cupo del proveedor. Al alcanzarlo se avisa al administrador.</li>
 * </ul>
 */
@Component
@Slf4j
public class AccountEmailThrottle {

    static final Duration INTERVAL = Duration.ofMinutes(1);
    private static final Duration HOUR = Duration.ofHours(1);
    private static final String EVERYONE = "todos";

    private final EmailSender emailSender;
    private final ApplicationEventPublisher events;
    private final int maxPerHour;
    private final KeyedLimiter perEmail;
    private final KeyedLimiter perIp;
    private final KeyedLimiter total;
    private final KeyedLimiter alarms;

    @Autowired
    public AccountEmailThrottle(EmailSender emailSender, ApplicationEventPublisher events,
                                @Value("${app.account-emails.max-per-hour-and-ip:20}") int maxPerHourAndIp,
                                @Value("${app.account-emails.max-per-hour:60}") int maxPerHour) {
        this(emailSender, events, maxPerHourAndIp, maxPerHour, Clock.systemUTC());
    }

    AccountEmailThrottle(EmailSender emailSender, ApplicationEventPublisher events, int maxPerHourAndIp,
                         int maxPerHour, Clock clock) {
        this.emailSender = emailSender;
        this.events = events;
        this.maxPerHour = maxPerHour;
        this.perEmail = new KeyedLimiter(1, INTERVAL, clock);
        this.perIp = new KeyedLimiter(maxPerHourAndIp, HOUR, clock);
        this.total = new KeyedLimiter(maxPerHour, HOUR, clock);
        this.alarms = new KeyedLimiter(1, HOUR, clock);
    }

    /**
     * Se llama antes de mirar la cuenta y cuenta igual exista o no el email: el 429 no revela nada.
     *
     * @throws ResponseStatusException 429 si esta IP, o entre todas, ya ha pedido demasiados
     */
    public void requireRoom(String clientIp) {
        // Sin proveedor no sale ningún correo: no hay nada que proteger.
        if (!emailSender.enabled()) return;
        if (total.exhausted(EVERYONE)) {
            if (alarms.tryRecord(EVERYONE)) {
                log.error("Tope de {} correos de registro y contraseña en una hora alcanzado", maxPerHour);
                events.publishEvent(new AccountEmailLimitReached(maxPerHour));
            }
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Ahora mismo no podemos mandar más correos. Entra con Google o prueba dentro de una hora.");
        }
        if (!perIp.tryRecord(clientIp)) {
            log.warn("Demasiados correos de registro o contraseña pedidos desde la IP {}", clientIp);
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Se han pedido demasiados correos desde tu conexión. Entra con Google o prueba dentro de una hora.");
        }
    }

    /** Si se puede mandar ya un correo a este email; si sí, cuenta como mandado. */
    boolean tryAcquire(String email) {
        return perEmail.tryRecord(email);
    }

    /** Manda el correo y lo apunta en el total de la hora. */
    void send(EmailSender.Email email) {
        total.record(EVERYONE);
        emailSender.send(email);
    }
}
