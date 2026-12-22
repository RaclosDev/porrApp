package app.porrapp.controller;

import app.porrapp.service.notification.ReminderUnsubscribe;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;

/**
 * Enlace de la cabecera {@code List-Unsubscribe} de los recordatorios por correo. El botón «Cancelar suscripción» de
 * Gmail o Apple Mail manda el POST (RFC 8058). Abrirlo en el navegador solo enseña un botón: los filtros de correo
 * visitan los enlaces, y un GET no puede dar de baja a nadie.
 */
@RestController
@RequestMapping(ReminderUnsubscribe.PATH)
@RequiredArgsConstructor
public class ReminderUnsubscribeController {

    private static final MediaType HTML = new MediaType(MediaType.TEXT_HTML, StandardCharsets.UTF_8);

    private final ReminderUnsubscribe unsubscribe;

    @GetMapping
    public ResponseEntity<String> ask(@RequestParam(name = "c", required = false) String account,
                                      @RequestParam(name = "f", required = false) String signature) {
        if (!unsubscribe.isValid(account, signature)) return invalid();
        // Los dos valores ya están comprobados: solo pueden ser cifras y la firma del servidor.
        return page(HttpStatus.OK, "Recordatorios por correo", """
                <p>¿Quieres dejar de recibir los recordatorios de predicción?</p>
                <form method="post" action="%s?c=%s&amp;f=%s"><button>Desactivar recordatorios</button></form>"""
                .formatted(ReminderUnsubscribe.PATH, account, signature));
    }

    @PostMapping
    public ResponseEntity<String> turnOff(@RequestParam(name = "c", required = false) String account,
                                          @RequestParam(name = "f", required = false) String signature) {
        if (!unsubscribe.turnOff(account, signature)) return invalid();
        return page(HttpStatus.OK, "Recordatorios desactivados",
                "<p>Puedes volver a activarlos en tu perfil, en «Avisos».</p>");
    }

    private static ResponseEntity<String> invalid() {
        return page(HttpStatus.BAD_REQUEST, "Este enlace no vale",
                "<p>Desactiva los recordatorios en tu perfil, en «Avisos».</p>");
    }

    private static ResponseEntity<String> page(HttpStatus status, String title, String body) {
        return ResponseEntity.status(status).contentType(HTML).cacheControl(CacheControl.noStore())
                .header("X-Robots-Tag", "noindex")
                .header("Referrer-Policy", "no-referrer")
                .body("""
                        <!DOCTYPE html>
                        <html lang="es">
                        <head>
                        <meta charset="utf-8">
                        <meta name="viewport" content="width=device-width, initial-scale=1">
                        <title>%1$s · PorrApp</title>
                        <style>
                        body { margin: 0; padding: 48px 20px; background: #f3ecdc; color: #111827; font: 17px/1.5 system-ui, sans-serif; text-align: center; }
                        h1 { font-size: 24px; }
                        button { min-height: 48px; padding: 0 24px; border: 0; border-radius: 6px; background: #111827; color: #f3ecdc; font: inherit; font-weight: 700; cursor: pointer; }
                        a { color: inherit; }
                        </style>
                        </head>
                        <body>
                        <h1>%1$s</h1>
                        %2$s
                        <p><a href="/">Ir a PorrApp</a></p>
                        </body>
                        </html>
                        """.formatted(title, body));
    }
}
