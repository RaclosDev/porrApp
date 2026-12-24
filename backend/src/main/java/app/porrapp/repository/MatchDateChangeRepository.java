package app.porrapp.repository;

import app.porrapp.model.MatchDateChange;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Set;

public interface MatchDateChangeRepository extends JpaRepository<MatchDateChange, MatchDateChange.Key> {

    /** Alguien cerró o reabrió ese partido con predicciones ya hechas. */
    boolean existsByMatchId(Long matchId);

    /** Partidos de una competición cuya fecha cambió esa persona cerrándolos o reabriéndolos. */
    @Query("SELECT c.matchId FROM MatchDateChange c WHERE c.userId = :userId"
            + " AND c.matchId IN (SELECT m.id FROM Match m WHERE m.competition.id = :competitionId)")
    Set<Long> findMatchIds(@Param("userId") Long userId, @Param("competitionId") Long competitionId);
}
