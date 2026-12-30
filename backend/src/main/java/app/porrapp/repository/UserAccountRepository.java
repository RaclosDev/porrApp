package app.porrapp.repository;

import app.porrapp.model.UserAccount;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface UserAccountRepository extends JpaRepository<UserAccount, Long>, UserAccountLookup {
    
    /** Usuario de una cuenta de Google, por el claim "sub" de su ID token. */
    Optional<UserAccount> findByGoogleSub(String googleSub);

    /** Usuario de una cuenta de Apple, por el claim "sub" de su ID token. */
    Optional<UserAccount> findByAppleSub(String appleSub);

    /** Implementado en {@link UserAccountRepositoryImpl}: se reutiliza dentro de la transacción. */
    @Override
    Optional<UserAccount> findByGoogleEmail(String googleEmail);

    /** Si el email ya es de alguna cuenta, sin distinguir mayúsculas. */
    boolean existsByGoogleEmailIgnoreCase(String googleEmail);

    /** La cuenta de un email sin distinguir mayúsculas (hay cuentas antiguas guardadas con ellas). */
    Optional<UserAccount> findFirstByGoogleEmailIgnoreCase(String googleEmail);

    Optional<UserAccount> findByParticipantName(String participantName);

    /** Cuentas sin iniciar ni refrescar sesión desde {@code cutoff}. */
    @Query("select u.id from UserAccount u where u.lastActiveAt < :cutoff order by u.id")
    List<Long> findIdsInactiveSince(@Param("cutoff") Instant cutoff);

    /** Apunta la versión de la app de Android con la que se ha abierto la cuenta. @return filas cambiadas */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update UserAccount u set u.androidAppVersion = :version, u.androidAppSeenAt = :seenAt where u.googleEmail = :email")
    int recordAndroidAppVersion(@Param("email") String email, @Param("version") int version, @Param("seenAt") Instant seenAt);

    @Modifying
    @Query("update UserAccount u set u.timeZone = :timeZone where u.id = :id")
    void recordTimeZone(@Param("id") Long id, @Param("timeZone") String timeZone);

    @Modifying
    @Query("update UserAccount u set u.iphoneSeenAt = :seenAt where u.id = :id")
    void recordIphone(@Param("id") Long id, @Param("seenAt") Instant seenAt);

    @Modifying
    @Query("update UserAccount u set u.androidSeenAt = :seenAt where u.id = :id")
    void recordAndroid(@Param("id") Long id, @Param("seenAt") Instant seenAt);

    /**
     * Quienes tienen un móvil con la app de Android registrado, no la han abierto desde {@code since} y quieren
     * recordatorios. Cuenta el móvil y no la versión apuntada: las apps más antiguas no la mandan. Cada vez que
     * se abre, la app apunta su versión o, si no la sabe, vuelve al menos a registrar el móvil.
     */
    @Query("""
            select u.id from UserAccount u where u.matchRemindersEnabled = true
            and (u.androidAppSeenAt is null or u.androidAppSeenAt < :since)
            and exists (select 1 from PushSubscription s where s.user = u and s.endpoint like 'fcm-token:%')
            and not exists (select 1 from PushSubscription s where s.user = u and s.endpoint like 'fcm-token:%'
                and s.lastSeenAt >= :since)
            order by u.id
            """)
    List<Long> findIdsWithAndroidAppUnopenedSince(@Param("since") Instant since);

    boolean existsByParticipantNameIgnoreCase(String participantName);

    boolean existsByParticipantNameIgnoreCaseAndIdNot(String participantName, Long id);
}
