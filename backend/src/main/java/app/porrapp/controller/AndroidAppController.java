package app.porrapp.controller;

import app.porrapp.dto.AndroidAppVersionRequest;
import app.porrapp.service.account.AndroidAppVersionService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;

/** La app de Android cuenta con qué versión se está usando la cuenta (siempre la del token). */
@RestController
@RequiredArgsConstructor
public class AndroidAppController {
    private final AndroidAppVersionService versions;

    @PutMapping("/api/users/me/android-app")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void recordVersion(@Valid @RequestBody AndroidAppVersionRequest request, Principal principal) {
        versions.record(principal.getName(), request.version());
    }
}
