package app.porrapp.service.board;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.function.Consumer;

/** Pregunta si siguen jugando en las noches que llevan horas sin apuntes y cierra las que nadie contesta. */
@Slf4j
@Component
@RequiredArgsConstructor
public class BoardNightScheduler {

    private final BoardNights nights;

    @Scheduled(fixedDelayString = "PT10M", initialDelayString = "PT2M")
    @SchedulerLock(name = "boardIdleNights", lockAtMostFor = "PT9M", lockAtLeastFor = "PT1M")
    public void run() {
        each(nights.toClose(), nights::closeIdle);
        each(nights.toAsk(), nights::ask);
    }

    private void each(List<Long> ids, Consumer<Long> action) {
        for (Long id : ids) {
            try {
                action.accept(id);
            } catch (RuntimeException e) {
                log.error("No se pudo revisar la noche de juegos {}", id, e);
            }
        }
    }
}
