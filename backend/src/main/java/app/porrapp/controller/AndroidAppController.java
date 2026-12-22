package app.porrapp.controller;

import app.porrapp.dto.AndroidAppPolicyResponse;
import app.porrapp.dto.AndroidAppVersionRequest;
import app.porrapp.service.account.AndroidAppVersionService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;

/** La app de Android cuenta con qué versión se está usando la cuenta (siempre la del token). */
@RestController
@RequiredArgsConstructor
public class AndroidAppController {
    private final AndroidAppVersionService versions;

    /** Con 0 no se bloquea ninguna; se sube solo si una versión antigua deja de funcionar con el servidor. */
    @Value("${app.android.min-version:0}")
    private int minVersion;

    @GetMapping("/api/users/me/android-app")
    public AndroidAppPolicyResponse policy() {
        return new AndroidAppPolicyResponse(minVersion);
    }

    @PutMapping("/api/users/me/android-app")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void recordVersion(@Valid @RequestBody AndroidAppVersionRequest request, Principal principal) {
        versions.record(principal.getName(), request.version());
    }
}
