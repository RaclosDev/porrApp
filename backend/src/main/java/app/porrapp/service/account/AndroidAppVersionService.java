package app.porrapp.service.account;

import app.porrapp.repository.UserAccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

/**
 * Apunta en cada cuenta con qué versión de la app de Android se abrió por última vez: así se sabe
 * quién la tiene instalada y quién no la ha actualizado, para el seguimiento de errores.
 */
@Service
@RequiredArgsConstructor
public class AndroidAppVersionService {
    private final UserAccountRepository users;

    @Transactional
    public void record(String email, int version) {
        users.recordAndroidAppVersion(email, version, Instant.now());
    }
}
