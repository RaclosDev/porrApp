package app.porrapp.service.league;

import app.porrapp.model.PokerSession;
import app.porrapp.repository.PokerSessionRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

/**
 * Pasa una sola vez los torneos jugados antes del reparto según entradas a sus puntos, para que la
 * clasificación siga una sola regla. El dinero no cambia. Cada torneo pasado queda marcado como según
 * entradas, así que al volver a arrancar no se toca otra vez.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class PokerPointsBackfill {
    /** Solo los cerrados antes de llegar el reparto según entradas; los de después los decide cada torneo. */
    static final long BEFORE = Instant.parse("2026-12-12T00:00:00Z").toEpochMilli();

    private final PokerSessionRepository sessions;

    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void backfill() {
        long now = System.currentTimeMillis();
        List<PokerSession> pending = sessions.findAll().stream()
                .filter(session -> session.getClosedAt() != null && session.getClosedAt() < BEFORE
                        && !session.getSettings().byEntries())
                .toList();
        if (pending.isEmpty()) return;
        pending.forEach(session -> {
            PokerTournament.recalculatePoints(session, now);
            session.setRevision(session.getRevision() + 1);
        });
        sessions.saveAll(pending);
        log.info("Puntos según entradas recalculados en {} torneos de póker", pending.size());
    }
}
