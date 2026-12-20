package app.porrapp.service.admin;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;

/**
 * Lee cuándo empezó por última vez cada tarea programada. ShedLock lo apunta en su tabla al tomar el
 * cierre, con la hora de la base de datos en UTC.
 */
@Component
@RequiredArgsConstructor
public class SchedulerLockReader {

    private final JdbcTemplate jdbc;

    /**
     * Tareas de la lista cuya última ejecución empezó hace más de {@code idle}. Una que todavía no ha
     * corrido nunca no tiene fila y no sale.
     */
    public List<String> idleFor(Collection<String> names, Duration idle) {
        if (names.isEmpty()) return List.of();
        String marks = String.join(",", Collections.nCopies(names.size(), "?"));
        List<Object> args = new ArrayList<>(names);
        args.add(idle.toSeconds());
        return jdbc.queryForList("SELECT name FROM shedlock WHERE name IN (" + marks + ")"
                + " AND locked_at < timezone('utc', CURRENT_TIMESTAMP) - make_interval(secs => ?) ORDER BY name",
                String.class, args.toArray());
    }
}
