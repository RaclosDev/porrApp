package app.porrapp.repository;

import app.porrapp.model.PushDeliveryRetry;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;

public interface PushDeliveryRetryRepository extends JpaRepository<PushDeliveryRetry, Long> {
    List<PushDeliveryRetry> findTop20ByFinishedAtIsNullAndNextAttemptAtLessThanEqualOrderByNextAttemptAtAsc(Instant now);

    java.util.Optional<PushDeliveryRetry> findByReceiptToken(java.util.UUID token);

    @Modifying
    @Query("delete from PushDeliveryRetry p where p.expiresAt < :before")
    int deleteExpiredBefore(Instant before);

    @Modifying
    @Query(value = """
            INSERT INTO push_delivery_retries
                (subscription_id, user_id, payload, payload_hash, created_at, expires_at, next_attempt_at)
            VALUES (:subscriptionId, :userId, :payload, :hash, :now, :expires, :next)
            ON CONFLICT (subscription_id, user_id, payload_hash) DO NOTHING
            """, nativeQuery = true)
    int enqueue(Long subscriptionId, Long userId, String payload, String hash, Instant now,
                Instant expires, Instant next);

    /**
     * Cuentas a las que el servicio push ha aceptado al menos {@code minimum} avisos distintos con acuse y
     * cuyos dispositivos no han confirmado ninguno: el servidor los da por entregados y nadie los ha visto.
     * Quien confirma en algún dispositivo no cuenta, aunque tenga otro que ya no responde.
     *
     * @param since   avisos aceptados desde entonces
     * @param settled margen para que el acuse del último aviso tenga tiempo de llegar
     */
    @Query(value = """
            SELECT r.user_id FROM push_delivery_retries r
            WHERE r.receipt_expected AND r.accepted_at >= :since AND r.accepted_at < :settled
            GROUP BY r.user_id
            HAVING COUNT(DISTINCT r.payload_hash) >= :minimum AND COUNT(r.received_at) = 0
            ORDER BY r.user_id
            """, nativeQuery = true)
    List<Long> findUserIdsWithoutAnyReceipt(Instant since, Instant settled, int minimum);
}
