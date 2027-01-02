package app.porrapp.repository;

import app.porrapp.model.LeagueCashMove;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface LeagueCashMoveRepository extends JpaRepository<LeagueCashMove, Long> {

    List<LeagueCashMove> findByLeagueIdOrderById(Long leagueId);

    List<LeagueCashMove> findByPlayerKeyOrderById(String playerKey);

    boolean existsByLeagueIdAndPlayerKey(Long leagueId, String playerKey);

    boolean existsByLeagueIdAndRequestId(Long leagueId, UUID requestId);

    long deleteByIdAndLeagueId(Long id, Long leagueId);
}
