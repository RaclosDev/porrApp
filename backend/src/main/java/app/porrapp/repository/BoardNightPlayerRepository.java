package app.porrapp.repository;

import app.porrapp.model.BoardNightPlayer;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface BoardNightPlayerRepository extends JpaRepository<BoardNightPlayer, BoardNightPlayer.Key> {

    List<BoardNightPlayer> findByNightIdIn(Collection<Long> nightIds);

    List<BoardNightPlayer> findByPlayerId(Long playerId);

    List<BoardNightPlayer> findByPlayerIdIn(Collection<Long> playerIds);
}
