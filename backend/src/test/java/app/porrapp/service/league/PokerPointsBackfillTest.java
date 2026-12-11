package app.porrapp.service.league;

import app.porrapp.dto.PokerDTO.*;
import app.porrapp.model.PokerSession;
import app.porrapp.repository.PokerSessionRepository;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.*;

class PokerPointsBackfillTest {
    @Test
    void recalculatesOnlyOldClosedTournamentsOnce() {
        var old = closed(1L, PokerPointsBackfill.BEFORE - 1);
        var recent = closed(2L, PokerPointsBackfill.BEFORE + 1);
        var open = closed(3L, PokerPointsBackfill.BEFORE - 1);
        open.setClosedAt(null);
        var repository = mock(PokerSessionRepository.class);
        when(repository.findAll()).thenReturn(List.of(old, recent, open));

        new PokerPointsBackfill(repository).backfill();

        assertThat(old.getSettings().byEntries()).isTrue();
        assertThat(old.getRevision()).isEqualTo(1);
        assertThat(old.getEntries()).extracting(Entry::points)
                .containsExactly(new BigDecimal("4.00"), new BigDecimal("1.00"), new BigDecimal("1.00"));
        assertThat(recent.getSettings().byEntries()).isFalse();
        assertThat(open.getSettings().byEntries()).isFalse();
        verify(repository).saveAll(List.of(old));

        clearInvocations(repository);
        new PokerPointsBackfill(repository).backfill();
        verify(repository, never()).saveAll(anyList());
    }

    private static PokerSession closed(long id, long closedAt) {
        var session = new PokerSession();
        session.setId(id);
        session.setStartedAt(1L);
        session.setClosedAt(closedAt);
        session.setSettings(new Settings(101, 100, null, null, List.of(70, 30),
                List.of(new BlindLevel(10, 1, 2, 0))));
        session.setEntries(List.of(new Entry(1, "Ana", 0, 0), new Entry(2, "Luis", 0, 0),
                new Entry(3, "Paz", 0, 0)));
        session.setEliminations(List.of(3L, 2L));
        return session;
    }
}
