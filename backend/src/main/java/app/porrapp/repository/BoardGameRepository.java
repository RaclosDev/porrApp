package app.porrapp.repository;

import app.porrapp.model.BoardGame;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface BoardGameRepository extends JpaRepository<BoardGame, Long> {

    List<BoardGame> findByLeagueIdOrderByIdAsc(Long leagueId);

    long countByLeagueId(Long leagueId);

    /** El juego con su fila bloqueada: dos cambios a la vez entran de uno en uno. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT g FROM BoardGame g WHERE g.id = :id")
    Optional<BoardGame> findWithLockById(@Param("id") Long id);
}
