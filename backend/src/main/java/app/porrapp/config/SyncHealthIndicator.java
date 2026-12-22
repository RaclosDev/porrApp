package app.porrapp.config;

import app.porrapp.service.sync.SyncService;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;

/**
 * HealthIndicator de Spring Boot Actuator para monitorizar la salud de la sincronizacion deportiva.
 */
@Component
@RequiredArgsConstructor
public class SyncHealthIndicator implements HealthIndicator {

    /** Con una pasada completa cada 15 minutos, una hora sin ninguna es que ha dejado de ejecutarse. */
    static final long STALE_MINUTES = 60;

    private final SyncService syncService;

    @Override
    public Health health() {
        Instant lastSync = syncService.getLastSyncTime();
        if (lastSync == null) {
            return Health.up()
                    .withDetail("syncStatus", "INITIALIZING")
                    .withDetail("message", "Sincronizador en espera del primer ciclo")
                    .build();
        }

        long minutesSinceLastSync = Duration.between(lastSync, Instant.now()).toMinutes();
        String status = syncService.getLastSyncStatus();

        boolean ok = "success".equalsIgnoreCase(status) || "INITIALIZING".equalsIgnoreCase(status);
        Health.Builder builder = ok && minutesSinceLastSync <= STALE_MINUTES
                ? Health.up()
                : Health.down();

        return builder
                .withDetail("lastSyncTime", lastSync.toString())
                .withDetail("minutesSinceLastSync", minutesSinceLastSync)
                .withDetail("status", status)
                .withDetail("matchesUpdated", syncService.getLastMatchesUpdated())
                .withDetail("teamsUpdated", syncService.getLastTeamsUpdated())
                .withDetail("lastError", syncService.getLastErrorMessage() != null ? syncService.getLastErrorMessage() : "None")
                .build();
    }
}
