package app.porrapp.config;

import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.ScoreInvalidationService;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Expiry;
import net.javacrumbs.shedlock.core.LockProvider;
import net.javacrumbs.shedlock.provider.jdbctemplate.JdbcTemplateLockProvider;
import net.javacrumbs.shedlock.spring.annotation.EnableSchedulerLock;
import org.springframework.boot.cache.autoconfigure.CacheManagerCustomizer;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

import java.time.Duration;
import java.time.Instant;

/**
 * Caché en memoria (clasificación, partidos, ligas), tareas programadas (sincronización con ESPN,
 * goleadores) y tareas asíncronas (importar el calendario de una liga recién creada).
 * Cada tarea programada toma un bloqueo en la tabla {@code shedlock}: si hay dos instancias a la vez
 * (p. ej. durante un despliegue) solo una la ejecuta, y no se mandan recordatorios duplicados.
 */
@Configuration
@EnableCaching
@EnableScheduling
@EnableAsync
@EnableSchedulerLock(defaultLockAtMostFor = "PT30M")
public class ApplicationFeaturesConfig {

    private static final Duration LEADERBOARD_TTL = Duration.ofMinutes(10);

    /**
     * La clasificación dura en memoria lo mismo que las demás cachés ({@code spring.cache.caffeine.spec}), salvo las de
     * superviviente, que caducan en el siguiente cierre: quien no ha elegido cae sin que ningún partido avise.
     */
    @Bean
    public CacheManagerCustomizer<CaffeineCacheManager> leaderboardCache() {
        return caches -> caches.registerCustomCache(ScoreInvalidationService.LEADERBOARD_CACHE, Caffeine.newBuilder()
                .maximumSize(5000)
                .expireAfter(Expiry.writing((Object league, Object rows) ->
                        LeaderboardService.cacheFor(rows, LEADERBOARD_TTL, Instant.now())))
                .build());
    }

    @Bean
    public LockProvider lockProvider(JdbcTemplate jdbcTemplate) {
        return new JdbcTemplateLockProvider(JdbcTemplateLockProvider.Configuration.builder()
                .withJdbcTemplate(jdbcTemplate)
                .usingDbTime()
                .build());
    }
}
