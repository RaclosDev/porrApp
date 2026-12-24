package app.porrapp.repository;

import app.porrapp.model.LeaguePrizeLeaver;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface LeaguePrizeLeaverRepository extends JpaRepository<LeaguePrizeLeaver, Long> {

    List<LeaguePrizeLeaver> findByLeagueIdOrderByIdDesc(Long leagueId);

    List<LeaguePrizeLeaver> findByPlayerKeyOrderById(String playerKey);
}
