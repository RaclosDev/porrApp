package app.porrapp.repository;

import app.porrapp.model.BoardEntryValue;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface BoardEntryValueRepository extends JpaRepository<BoardEntryValue, BoardEntryValue.Key> {

    List<BoardEntryValue> findByEntryIdIn(Collection<Long> entryIds);

    List<BoardEntryValue> findByEntryId(Long entryId);

    void deleteByEntryId(Long entryId);
}
