package app.porrapp.controller;

import app.porrapp.dto.AccessTokenResponse;
import app.porrapp.dto.ErrorResponse;
import app.porrapp.service.account.SessionService;
import app.porrapp.service.account.SessionService.SessionTokens;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Sesión con refresh token. Todas las rutas cuelgan de {@link RefreshTokenCookie#PATH}, que es
 * el único sitio al que el navegador manda la cookie. Al usar una cookie son vulnerables a
 * CSRF: las protegen SameSite=Strict y la comprobación de origen de {@code CsrfOriginFilter}.
 */
@RestController
@RequestMapping(RefreshTokenCookie.PATH)
@RequiredArgsConstructor
public class AuthSessionController {

    private final SessionService sessionService;

    /** Rota el refresh token de la cookie y devuelve un access token nuevo. */
    @PostMapping("/refresh")
    public ResponseEntity<?> refresh(
            @CookieValue(name = RefreshTokenCookie.NAME, required = false) String refreshToken,
            @RequestHeader(name = HttpHeaders.USER_AGENT, required = false) String userAgent,
            @RequestHeader(name = "X-Time-Zone", required = false) String timeZone) {
        return sessionService.refresh(refreshToken)
                .<ResponseEntity<?>>map(tokens -> {
                    sessionService.recordPhone(tokens.user(), userAgent);
                    sessionService.recordTimeZone(tokens.user(), timeZone);
                    return withSession(tokens);
                })
                .orElseGet(() -> unauthorized().header(HttpHeaders.SET_COOKIE, RefreshTokenCookie.cleared())
                        .body(new ErrorResponse("La sesión ha caducado. Vuelve a iniciar sesión.")));
    }

    /** Revoca la sesión de la cookie y la borra. Responde 204 aunque no hubiera sesión. */
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
            @CookieValue(name = RefreshTokenCookie.NAME, required = false) String refreshToken) {
        sessionService.end(refreshToken);
        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, RefreshTokenCookie.cleared())
                .build();
    }

    private static ResponseEntity<AccessTokenResponse> withSession(SessionTokens tokens) {
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, RefreshTokenCookie.of(tokens.refreshToken(), tokens.refreshExpiresAt()))
                .body(new AccessTokenResponse(tokens.accessToken()));
    }

    private static ResponseEntity.BodyBuilder unauthorized() {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED);
    }
}
