package app.porrapp.service.account;

import app.porrapp.service.notification.EmailSender.Email;

import java.util.List;

/** Correo que sustituye a un aviso cuando ningún dispositivo de la cuenta puede recibirlo ({@link AccountEmail}). */
public final class ReminderEmails {

    private ReminderEmails() {
    }

    /**
     * Recordatorio de predicciones pendientes, con el mismo título y texto que la notificación.
     *
     * @param title  título del aviso («Te falta predecir Betis – Sevilla»)
     * @param detail texto del aviso («Los del barrio · cierra a las 21:00»)
     * @param link   pantalla de la app donde se predice
     */
    public static Email predictionReminder(String to, String participantName, String title, String detail,
                                           String link, String baseUrl) {
        return AccountEmail.build(to, new AccountEmail.Content(
                title,
                detail,
                title,
                participantName,
                List.of(detail + ".",
                        "Te lo mandamos por correo porque ahora mismo ningún dispositivo tuyo recibe los avisos"
                                + " de PorrApp. Por correo llega como mucho uno al día."),
                null,
                "Hacer mi predicción",
                link,
                "Si prefieres no recibir recordatorios, desactívalos en PorrApp, en tu perfil, dentro de «Avisos».",
                true), baseUrl);
    }
}
