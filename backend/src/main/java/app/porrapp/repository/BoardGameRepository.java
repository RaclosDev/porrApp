package app.porrapp.repository;

import app.porrapp.model.BoardGame;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BoardGameRepository extends JpaRepository<BoardGame, Long> {

    List<BoardGame> findByLeagueIdOrderByIdAsc(Long leagueId);

    long countByLeagueId(Long leagueId);
}
