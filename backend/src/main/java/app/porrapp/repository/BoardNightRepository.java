package app.porrapp.repository;

import app.porrapp.model.BoardNight;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;

public interface BoardNightRepository extends JpaRepository<BoardNight, Long> {

    Optional<BoardNight> findByLeagueIdAndPlayedOn(Long leagueId, LocalDate playedOn);

    List<BoardNight> findByLeagueIdAndPlayedOnGreaterThanOrderByPlayedOnAsc(Long leagueId, LocalDate after);

    List<BoardNight> findByLeagueIdAndPlayedOnLessThanOrderByPlayedOnDesc(Long leagueId, LocalDate before,
                                                                          Pageable page);

    List<BoardNight> findByLeagueIdAndFormatIsNotNullAndPlayedOnBetweenOrderByPlayedOnDesc(Long leagueId,
                                                                                           LocalDate from, LocalDate to);

    /** La quedada con su fila bloqueada: las partidas de un mismo día se numeran de una en una. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT n FROM BoardNight n WHERE n.id = :id")
    Optional<BoardNight> findWithLockById(@Param("id") Long id);

    /**
     * Crea la quedada del día si no existe; dos a la vez dejan una sola.
     *
     * @return 1 si la ha creado esta llamada
     */
    @Modifying
    @Query(value = "INSERT INTO board_nights (league_id, played_on, created_by_user_id)"
            + " VALUES (:leagueId, :playedOn, :userId) ON CONFLICT (league_id, played_on) DO NOTHING", nativeQuery = true)
    int createIfMissing(@Param("leagueId") Long leagueId, @Param("playedOn") LocalDate playedOn,
                        @Param("userId") Long userId);

    List<BoardNight> findByLeagueIdAndFormatGameId(Long leagueId, Long formatGameId);

    /** Noches de días anteriores jugadas que nadie ha terminado y con algo apuntado desde {@code since}. */
    @Query("SELECT n FROM BoardNight n WHERE n.leagueId = :leagueId AND n.playedOn < :today AND n.closedAt IS NULL"
            + " AND n.activeAt > :since AND EXISTS (SELECT 1 FROM BoardMatch m WHERE m.nightId = n.id)"
            + " ORDER BY n.playedOn DESC")
    List<BoardNight> findOpenBefore(@Param("leagueId") Long leagueId, @Param("today") LocalDate today,
                                    @Param("since") Instant since);

    /** Vuelve a abrir la noche terminada si es la de hoy. */
    @Modifying(flushAutomatically = true)
    @Query("UPDATE BoardNight n SET n.closedAt = NULL, n.activeAt = NULL"
            + " WHERE n.id = :id AND n.closedAt IS NOT NULL AND n.playedOn >= :today")
    int reopenToday(@Param("id") Long id, @Param("today") LocalDate today);

    /** Apunta que la noche sigue en marcha, si no se ha terminado ni se ha quedado olvidada. */
    @Modifying(flushAutomatically = true)
    @Query("UPDATE BoardNight n SET n.activeAt = :now, n.askedAt = NULL WHERE n.id = :id AND n.closedAt IS NULL"
            + " AND (n.activeAt IS NULL OR n.activeAt < :recent OR n.askedAt IS NOT NULL)"
            + " AND (n.playedOn >= :today OR n.activeAt > :since)")
    int touch(@Param("id") Long id, @Param("now") Instant now, @Param("recent") Instant recent,
              @Param("today") LocalDate today, @Param("since") Instant since);

    @Query("SELECT n.id FROM BoardNight n WHERE n.closedAt IS NULL AND n.askedAt IS NULL"
            + " AND n.activeAt > :since AND n.activeAt <= :until"
            + " AND EXISTS (SELECT 1 FROM BoardMatch m WHERE m.nightId = n.id)")
    List<Long> findIdleToAsk(@Param("since") Instant since, @Param("until") Instant until);

    @Query("SELECT n.id FROM BoardNight n WHERE n.closedAt IS NULL AND n.activeAt <= :until")
    List<Long> findIdleToClose(@Param("until") Instant until);

    /** @return 1 si la pregunta le toca a esta llamada; 0 si ya se hizo, se terminó o acaban de apuntar */
    @Modifying(flushAutomatically = true)
    @Query("UPDATE BoardNight n SET n.askedAt = :now WHERE n.id = :id AND n.closedAt IS NULL AND n.askedAt IS NULL"
            + " AND n.activeAt <= :until")
    int markAsked(@Param("id") Long id, @Param("now") Instant now, @Param("until") Instant until);

    /** Cuentas de quienes han jugado alguna partida esa noche. */
    @Query("SELECT DISTINCT p.userId FROM ScoreTrackerPlayer p, BoardSidePlayer s, BoardMatchSide d, BoardMatch m"
            + " WHERE m.nightId = :id AND d.matchId = m.id AND s.sideId = d.id AND p.id = s.playerId"
            + " AND p.userId IS NOT NULL")
    Set<Long> findUserIdsWhoPlayed(@Param("id") Long id);

    List<BoardNight> findByIdIn(Collection<Long> ids);
}
