package app.porrapp.repository;

import app.porrapp.model.BoardNight;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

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

    List<BoardNight> findByIdIn(Collection<Long> ids);
}
