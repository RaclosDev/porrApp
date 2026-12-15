package app.porrapp.service.account;

import app.porrapp.TrackingTransactionManager;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PasskeyRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.account.AppleCredentialVerifier.AppleIdentity;
import app.porrapp.service.account.GoogleCredentialVerifier.GoogleIdentity;
import app.porrapp.service.account.SessionService.SessionTokens;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * El acceso con Google o Apple verifica el token antes y fuera de la transacción: con el servicio de
 * certificados sin contestar no se retiene ninguna conexión de la base de datos. La verificación sigue
 * siendo obligatoria y previa a crear la sesión.
 */
class AuthServiceTransactionTest {

    private final UserAccountRepository users = mock(UserAccountRepository.class);
    private final GoogleCredentialVerifier google = mock(GoogleCredentialVerifier.class);
    private final AppleCredentialVerifier apple = mock(AppleCredentialVerifier.class);
    private final SessionService sessions = mock(SessionService.class);
    private final TrackingTransactionManager transactions = new TrackingTransactionManager();
    private final AuthService service = new AuthService(users, google, apple, sessions,
            mock(PasskeyRepository.class), transactions);

    /** Qué pasó con la transacción en cada paso: "verify:fuera", "start:dentro"... */
    private final List<String> steps = new ArrayList<>();
    private final SessionTokens tokens = new SessionTokens("access", "refresh", java.time.Instant.EPOCH, null);

    private static String where() {
        return TransactionSynchronizationManager.isActualTransactionActive() ? "dentro" : "fuera";
    }

    private void recordSteps() {
        when(sessions.start(any())).thenAnswer(call -> {
            steps.add("start:" + where());
            return tokens;
        });
    }

    @Test
    void googleTokenIsVerifiedOutsideAnyTransactionAndTheSessionStartsInsideOne() {
        recordSteps();
        when(google.verify("credential")).thenAnswer(call -> {
            steps.add("verify:" + where());
            return new GoogleIdentity("sub-1", "ana@test.com", true, "Ana");
        });
        when(users.findByGoogleSub("sub-1")).thenReturn(Optional.empty());
        when(users.findByGoogleEmail("ana@test.com")).thenReturn(Optional.empty());
        when(users.save(any())).thenAnswer(call -> call.getArgument(0));

        SessionTokens result = service.loginWithGoogle("credential");

        assertThat(result).isSameAs(tokens);
        assertThat(steps).containsExactly("verify:fuera", "start:dentro");
        assertThat(transactions.begun).isEqualTo(1);
        assertThat(transactions.committed).isEqualTo(1);
    }

    @Test
    void appleTokenIsVerifiedOutsideAnyTransactionAndTheSessionStartsInsideOne() {
        recordSteps();
        when(apple.verify("id-token")).thenAnswer(call -> {
            steps.add("verify:" + where());
            return new AppleIdentity("apple-1", "bea@test.com", true);
        });
        UserAccount existing = UserAccount.builder().id(7L).appleSub("apple-1").build();
        when(users.findByAppleSub("apple-1")).thenReturn(Optional.of(existing));

        SessionTokens result = service.loginWithApple("id-token", null);

        assertThat(result).isSameAs(tokens);
        assertThat(steps).containsExactly("verify:fuera", "start:dentro");
        assertThat(transactions.committed).isEqualTo(1);
    }

    @Test
    void anInvalidGoogleTokenOpensNoTransactionAndStartsNoSession() {
        when(google.verify("bad")).thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Token de Google inválido"));

        assertThatThrownBy(() -> service.loginWithGoogle("bad"))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));

        assertThat(transactions.begun).isZero();
        verify(sessions, never()).start(any());
    }

    @Test
    void anInvalidAppleTokenOpensNoTransactionAndStartsNoSession() {
        when(apple.verify("bad")).thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Token de Apple inválido"));

        assertThatThrownBy(() -> service.loginWithApple("bad", null))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));

        assertThat(transactions.begun).isZero();
        verify(sessions, never()).start(any());
    }

    @Test
    void unverifiedEmailsAreRejectedBeforeTouchingTheDatabase() {
        when(google.verify("c")).thenReturn(new GoogleIdentity("sub", "x@test.com", false, null));
        when(apple.verify("a")).thenReturn(new AppleIdentity("sub", "x@test.com", false));

        assertThatThrownBy(() -> service.loginWithGoogle("c")).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> service.loginWithApple("a", null)).isInstanceOf(ResponseStatusException.class);

        assertThat(transactions.begun).isZero();
        verify(sessions, never()).start(any());
    }

    @Test
    void aFailureWhileRegisteringRollsBackTheTransactionAndNoSessionSurvives() {
        when(google.verify("credential")).thenReturn(new GoogleIdentity("sub-1", "ana@test.com", true, "Ana"));
        when(users.findByGoogleSub("sub-1")).thenReturn(Optional.empty());
        when(users.findByGoogleEmail("ana@test.com")).thenReturn(Optional.empty());
        when(users.save(any())).thenThrow(new IllegalStateException("BD caída"));

        assertThatThrownBy(() -> service.loginWithGoogle("credential")).isInstanceOf(IllegalStateException.class);

        assertThat(transactions.rolledBack).isEqualTo(1);
        assertThat(transactions.committed).isZero();
        verify(sessions, never()).start(any());
    }
}
