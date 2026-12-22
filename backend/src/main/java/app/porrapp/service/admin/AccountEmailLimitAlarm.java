package app.porrapp.service.admin;

import app.porrapp.service.account.AccountEmailLimitReached;
import app.porrapp.service.notification.PushMessage;
import lombok.RequiredArgsConstructor;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;

import java.time.Instant;

/** Avisa al administrador de que se han agotado los correos de registro y contraseña de la hora. */
@Component
@RequiredArgsConstructor
class AccountEmailLimitAlarm {

    private final AdminAlertSender alerts;

    /** Aparte de la petición que lo ha provocado: el aviso espera a la red. */
    @Async
    @EventListener
    public void onLimitReached(AccountEmailLimitReached event) {
        alerts.alert(new PushMessage("Demasiados correos de registro",
                "Se han mandado " + event.maxPerHour() + " correos de registro o contraseña en una hora. Hasta que pase,"
                        + " nadie puede registrarse con email ni recuperar la contraseña. Puede ser un abuso.",
                "/gestion-7k2q", "admin-account-emails"), Instant.now());
    }
}
