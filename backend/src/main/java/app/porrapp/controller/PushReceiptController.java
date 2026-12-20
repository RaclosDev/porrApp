package app.porrapp.controller;

import app.porrapp.service.notification.PushRetryQueue;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequiredArgsConstructor
public class PushReceiptController {
    private final PushRetryQueue queue;
    private final app.porrapp.service.notification.NativePushProbeService nativePushProbeService;
    private final app.porrapp.service.notification.PushSubscriptionService pushSubscriptionService;

    public record Receipt(UUID token) {}

    // El token aleatorio viaja dentro del push cifrado. Solo autoriza confirmar ese aviso;
    // no requiere la sesión de la app, que puede estar cerrada o haber caducado.
    @PostMapping("/api/push/receipts")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void acknowledge(@RequestBody Receipt receipt) {
        queue.acknowledge(receipt.token());
    }

    public record NativeState(UUID probe, boolean enabled) {}

    // La app de Android contesta a la consulta de NativePushProbeService. El identificador aleatorio
    // de la consulta viaja en el mensaje de FCM y es lo único que autoriza la respuesta.
    @PostMapping("/api/push/native-state")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void nativeState(@RequestBody NativeState state) {
        nativePushProbeService.answer(state.probe(), state.enabled());
    }

    public record NativeTokenChange(String previous, String current) {}

    // Google le ha cambiado el token a la app y ella lo sube sin esperar a que se abra la web. El token
    // anterior, que solo conocen ese móvil y el servidor, es lo que autoriza el cambio.
    @PostMapping("/api/push/native-token-changes")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void nativeTokenChanged(@RequestBody NativeTokenChange change) {
        pushSubscriptionService.replaceNativeToken(change.previous(), change.current());
    }

    public record NativeToken(String token) {}

    // La app pregunta si Google sigue admitiendo su token: 410 si ya no, y entonces pide uno nuevo.
    @PostMapping("/api/push/native-token-checks")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void nativeTokenCheck(@RequestBody NativeToken body) {
        if (!pushSubscriptionService.nativeTokenAlive(body.token())) {
            throw new app.porrapp.exception.BusinessException(HttpStatus.GONE,
                    "Google ya no admite el registro de avisos de este móvil.");
        }
    }
}
