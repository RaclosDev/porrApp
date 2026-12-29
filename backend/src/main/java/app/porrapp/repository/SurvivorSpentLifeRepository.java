package app.porrapp.repository;

import app.porrapp.model.SurvivorSpentLife;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SurvivorSpentLifeRepository extends JpaRepository<SurvivorSpentLife, SurvivorSpentLife.Key> {

    List<SurvivorSpentLife> findByIdLeagueId(Long leagueId);

    List<SurvivorSpentLife> findByIdLeagueIdAndIdUserId(Long leagueId, Long userId);

    List<SurvivorSpentLife> findByIdUserId(Long userId);
}
