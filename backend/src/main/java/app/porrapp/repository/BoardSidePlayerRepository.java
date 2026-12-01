package app.porrapp.repository;

import app.porrapp.model.BoardSidePlayer;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface BoardSidePlayerRepository extends JpaRepository<BoardSidePlayer, BoardSidePlayer.Key> {

    List<BoardSidePlayer> findBySideIdIn(Collection<Long> sideIds);

    List<BoardSidePlayer> findByLeagueId(Long leagueId);

    List<BoardSidePlayer> findByPlayerId(Long playerId);

    List<BoardSidePlayer> findByPlayerIdIn(Collection<Long> playerIds);

    boolean existsByPlayerId(Long playerId);
}
