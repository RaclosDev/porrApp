package app.porrapp.repository;

import app.porrapp.model.BoardMatchSide;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;

public interface BoardMatchSideRepository extends JpaRepository<BoardMatchSide, Long> {

    List<BoardMatchSide> findByMatchIdOrderBySeatAsc(Long matchId);

    List<BoardMatchSide> findByMatchIdInOrderBySeatAsc(Collection<Long> matchIds);

    @Query("SELECT s.matchId FROM BoardMatchSide s WHERE s.placement IS NULL AND s.matchId IN "
            + "(SELECT m.id FROM BoardMatch m WHERE m.status = 'FINISHED')")
    List<Long> findFinishedMatchIdsWithoutResult();

    @Query("SELECT s FROM BoardMatchSide s WHERE s.matchId IN (SELECT m.id FROM BoardMatch m WHERE m.leagueId = :leagueId)")
    List<BoardMatchSide> findByLeagueId(@Param("leagueId") Long leagueId);
}
