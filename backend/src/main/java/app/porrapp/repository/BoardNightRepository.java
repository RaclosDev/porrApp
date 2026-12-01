package app.porrapp.repository;

import app.porrapp.model.BoardNight;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface BoardNightRepository extends JpaRepository<BoardNight, Long> {

    Optional<BoardNight> findByLeagueIdAndPlayedOn(Long leagueId, LocalDate playedOn);

    List<BoardNight> findByLeagueIdAndPlayedOnGreaterThanOrderByPlayedOnAsc(Long leagueId, LocalDate after);

    List<BoardNight> findByLeagueIdAndPlayedOnLessThanOrderByPlayedOnDesc(Long leagueId, LocalDate before,
                                                                          Pageable page);

    List<BoardNight> findByIdIn(Collection<Long> ids);
}
