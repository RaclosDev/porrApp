package app.porrapp.repository;

import app.porrapp.model.SeasonStanding;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Set;

public interface SeasonStandingRepository extends JpaRepository<SeasonStanding, SeasonStanding.Key> {

    List<SeasonStanding> findByIdCompetitionId(Long competitionId);

    /** Tablas ya congeladas de la competición. */
    @Query("SELECT DISTINCT s.id.tableKey FROM SeasonStanding s WHERE s.id.competitionId = :competitionId")
    Set<String> findFrozenTables(@Param("competitionId") Long competitionId);
}
