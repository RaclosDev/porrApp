package app.porrapp.repository;

import app.porrapp.model.SurvivorLeftPick;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SurvivorLeftPickRepository extends JpaRepository<SurvivorLeftPick, SurvivorLeftPick.Key> {

    List<SurvivorLeftPick> findByIdLeagueId(Long leagueId);

    List<SurvivorLeftPick> findByIdLeagueIdAndIdUserId(Long leagueId, Long userId);

    List<SurvivorLeftPick> findByIdUserId(Long userId);
}
