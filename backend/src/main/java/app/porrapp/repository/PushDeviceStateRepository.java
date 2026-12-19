package app.porrapp.repository;

import app.porrapp.model.PushDeviceState;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface PushDeviceStateRepository extends JpaRepository<PushDeviceState, Long> {
    @Modifying
    @Query(value = """
            INSERT INTO push_device_states (user_id, device_id, permission, install_required, observed_at, last_prompt_at)
            VALUES (:userId, :deviceId, :permission, :installRequired, :now,
                CASE WHEN :promptShown THEN CAST(:now AS timestamptz) ELSE NULL END)
            ON CONFLICT (user_id, device_id) DO UPDATE SET permission = EXCLUDED.permission,
                install_required = EXCLUDED.install_required, observed_at = EXCLUDED.observed_at,
                last_prompt_at = COALESCE(EXCLUDED.last_prompt_at, push_device_states.last_prompt_at)
            """, nativeQuery = true)
    void observe(Long userId, UUID deviceId, String permission, boolean installRequired, boolean promptShown, Instant now);

    /**
     * Cuentas a las que no puede llegar ningún aviso aunque lo esperan: un dispositivo suyo ha dicho entre
     * {@code since} y {@code settled} que tiene los avisos permitidos, quieren alguno, están en una liga,
     * siguen con la sesión abierta y no tienen ningún dispositivo registrado. {@code settled} deja fuera a
     * quien acaba de entrar y todavía se está registrando.
     */
    @Query(value = """
            SELECT u.id FROM app_users u
            WHERE (u.match_reminders_enabled OR u.member_joined_alerts_enabled
                    OR u.matchday_finished_alerts_enabled OR u.poker_alerts_enabled OR u.board_game_alerts_enabled)
              AND EXISTS (SELECT 1 FROM push_device_states d WHERE d.user_id = u.id AND d.permission = 'granted'
                    AND d.observed_at >= :since AND d.observed_at <= :settled)
              AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
              AND EXISTS (SELECT 1 FROM refresh_token_families f WHERE f.user_id = u.id
                    AND f.revoked_at IS NULL AND f.expires_at > :settled)
              AND NOT EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.user_id = u.id)
            ORDER BY u.id
            """, nativeQuery = true)
    List<Long> findUserIdsAllowedWithoutDevice(Instant since, Instant settled);
}
