package app.porrapp.repository;

import app.porrapp.model.BoardEntry;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface BoardEntryRepository extends JpaRepository<BoardEntry, Long> {

    List<BoardEntry> findByMatchIdOrderByNumberAscIdAsc(Long matchId);

    List<BoardEntry> findByMatchIdIn(Collection<Long> matchIds);

    Optional<BoardEntry> findByMatchIdAndClientRequestId(Long matchId, UUID clientRequestId);

    long countByMatchId(Long matchId);
}
