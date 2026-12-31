package app.porrapp.repository;

import app.porrapp.model.BoardMatch;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface BoardMatchRepository extends JpaRepository<BoardMatch, Long> {

    List<BoardMatch> findByLeagueIdAndStatusOrderByIdAsc(Long leagueId, String status);

    List<BoardMatch> findByLeagueIdOrderByIdAsc(Long leagueId);

    List<BoardMatch> findByNightIdInOrderByIdAsc(Collection<Long> nightIds);

    List<BoardMatch> findByNightIdOrderByIdAsc(Long nightId);

    long countByNightId(Long nightId);

    long countByNightIdAndTournamentRoundIsNull(Long nightId);

    boolean existsByNightIdAndTournamentRoundGreaterThan(Long nightId, int round);

    /** El número más alto de la quedada, o 0: contar no vale si se ha quitado alguna. */
    @Query("SELECT coalesce(max(m.number), 0) FROM BoardMatch m WHERE m.nightId = :nightId")
    int lastNumber(@Param("nightId") Long nightId);

    long countByLeagueId(Long leagueId);

    long countByGameId(Long gameId);

    long countByLeagueIdAndStatus(Long leagueId, String status);

    Optional<BoardMatch> findByWatchToken(String watchToken);

    /** La partida con su fila bloqueada: dos apuntes a la vez se ordenan en vez de pisarse. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT m FROM BoardMatch m WHERE m.id = :id")
    Optional<BoardMatch> findWithLockById(@Param("id") Long id);

    Optional<BoardMatch> findByLeagueIdAndClientRequestId(Long leagueId, UUID clientRequestId);

    /**
     * Partidas en curso de días anteriores, con su fila bloqueada: si otro móvil las está cerrando, espera y
     * ya no las ve. Las de un torneo tienen más margen ({@code tournamentsBefore}): puede seguir otro día. Las
     * reabiertas después de {@code reopenedBefore} se están corrigiendo y no salen.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT m FROM BoardMatch m WHERE m.leagueId = :leagueId AND m.status = 'PLAYING'"
            + " AND (m.finishedAt IS NULL OR m.finishedAt < :reopenedBefore)"
            + " AND m.nightId IN (SELECT n.id FROM BoardNight n WHERE n.leagueId = :leagueId AND n.playedOn < :today"
            + " AND (m.tournamentRound IS NULL OR n.playedOn < :tournamentsBefore))"
            + " ORDER BY m.id")
    List<BoardMatch> findStaleWithLock(@Param("leagueId") Long leagueId, @Param("today") LocalDate today,
                                       @Param("tournamentsBefore") LocalDate tournamentsBefore,
                                       @Param("reopenedBefore") Instant reopenedBefore);

    /** Las partidas en curso de una noche, sin las del torneo, con su fila bloqueada. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT m FROM BoardMatch m WHERE m.nightId = :nightId AND m.status = 'PLAYING'"
            + " AND m.tournamentRound IS NULL ORDER BY m.id")
    List<BoardMatch> findPlayingWithLock(@Param("nightId") Long nightId);

    @Query("SELECT m.leagueId, count(m) FROM BoardMatch m WHERE m.leagueId IN :leagueIds GROUP BY m.leagueId")
    List<Object[]> countByLeague(@Param("leagueIds") Collection<Long> leagueIds);

    @Query("SELECT m.leagueId, count(m) FROM BoardMatch m WHERE m.leagueId IN :leagueIds AND m.status = :status GROUP BY m.leagueId")
    List<Object[]> countByLeagueAndStatus(@Param("leagueIds") Collection<Long> leagueIds, @Param("status") String status);
}
