package app.porrapp.repository;

import app.porrapp.model.LeagueBan;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface LeagueBanRepository extends JpaRepository<LeagueBan, LeagueBan.Key> {

    /** Los expulsados de la liga, del último al primero. */
    List<LeagueBan> findByIdLeagueIdOrderByBannedAtDesc(Long leagueId);

    List<LeagueBan> findByIdUserId(Long userId);
}
