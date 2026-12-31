package app.porrapp.service.board;

import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardNight;
import app.porrapp.model.League;
import app.porrapp.repository.BoardMatchRepository;
import app.porrapp.repository.BoardNightRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.service.league.BoardNightIdleEvent;
import app.porrapp.service.league.ScoreDayStartedEvent;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Qué noche se está jugando y cómo se termina. Una noche sigue abierta, aunque amanezca, hasta que alguien la
 * termina; si pasan horas sin apuntar nada se pregunta si siguen jugando y, si nadie contesta, se cierra sola.
 */
@Component
@RequiredArgsConstructor
public class BoardNights {

    /** Sin apuntar nada este tiempo se pregunta «¿seguís jugando?», y una partida nueva de otro día abre su noche. */
    static final Duration ASK_AFTER = Duration.ofHours(6);
    /** Sin apuntar nada este tiempo, la noche se cierra sola. */
    static final Duration CLOSE_AFTER = Duration.ofHours(12);
    /** Apuntar varias veces seguidas no reescribe la noche en cada apunte. */
    private static final Duration TOUCH_EVERY = Duration.ofMinutes(1);

    private final BoardAccess access;
    private final BoardViews views;
    private final BoardResults results;
    private final BoardNightRepository nights;
    private final BoardMatchRepository matches;
    private final LeagueRepository leagues;
    private final EntityManager entityManager;
    private final ApplicationEventPublisher events;

    /** El día de la noche que se está jugando: el de una anterior que sigue abierta o, si no hay, el de hoy. */
    LocalDate day(Long leagueId) {
        BoardNight open = openFromBefore(leagueId);
        return open == null ? access.today() : open.getPlayedOn();
    }

    private BoardNight openFromBefore(Long leagueId) {
        return nights.findOpenBefore(leagueId, access.today(), access.now().minus(CLOSE_AFTER)).stream()
                .findFirst().orElse(null);
    }

    /**
     * La noche en la que entra una partida nueva: la que sigue abierta o la de hoy, que se crea si no existe (y la
     * primera partida avisa a los demás miembros). Una de otro día que lleva horas parada se cierra antes.
     */
    BoardNight tonight(Long leagueId, Long userId) {
        BoardNight open = openFromBefore(leagueId);
        if (open != null) {
            if (open.getActiveAt().isAfter(access.now().minus(ASK_AFTER))) return open;
            close(open);
        }
        LocalDate today = access.today();
        return nights.findByLeagueIdAndPlayedOn(leagueId, today).orElseGet(() -> {
            if (nights.createIfMissing(leagueId, today, userId) == 1) {
                events.publishEvent(new ScoreDayStartedEvent(leagueId, userId));
            }
            return nights.findByLeagueIdAndPlayedOn(leagueId, today).orElseThrow();
        });
    }

    /** Ha empezado una partida: la noche está en marcha, y si es la de hoy y se había terminado, sigue. */
    void started(Long nightId) {
        nights.reopenToday(nightId, access.today());
        touched(nightId);
    }

    /** Se ha apuntado algo. Corregir una partida de una noche ya terminada no la vuelve a abrir. */
    void touched(Long nightId) {
        Instant now = access.now();
        nights.touch(nightId, now, now.minus(TOUCH_EVERY), access.today(), now.minus(CLOSE_AFTER));
    }

    /**
     * Termina la noche con lo apuntado; repetirlo no cambia nada. Un torneo sin acabar no se toca: puede seguir
     * otro día.
     */
    void close(BoardNight night) {
        // Primero las partidas y luego la noche, en el mismo orden en que las bloquea quien apunta.
        finish(matches.findPlayingWithLock(night.getId()));
        entityManager.flush();
        entityManager.refresh(night, LockModeType.PESSIMISTIC_WRITE);
        if (night.getClosedAt() == null) night.setClosedAt(access.now());
        nights.saveAndFlush(night);
    }

    /** Termina con lo apuntado cada partida, o la quita si no tiene nada apuntado. */
    void finish(Collection<BoardMatch> playing) {
        if (playing.isEmpty()) return;
        Map<Long, BoardViews.MatchData> data = views.loadAll(playing);
        for (BoardMatch match : playing) {
            BoardViews.MatchData one = data.get(match.getId());
            if (one.entries().isEmpty()) matches.delete(match);
            else results.finish(one, Map.of(), lastEntryAt(one));
        }
        matches.flush();
    }

    private static Instant lastEntryAt(BoardViews.MatchData data) {
        return data.entries().stream().map(entry -> entry.getUpdatedAt()).max(Comparator.naturalOrder())
                .orElse(data.match().getStartedAt());
    }

    // ---- Las que se han quedado abiertas ----

    List<Long> toAsk() {
        return nights.findIdleToAsk(access.now().minus(CLOSE_AFTER), access.now().minus(ASK_AFTER));
    }

    List<Long> toClose() {
        return nights.findIdleToClose(access.now().minus(CLOSE_AFTER));
    }

    /** Pregunta una sola vez, a quienes han jugado esa noche. */
    @Transactional
    public void ask(Long nightId) {
        BoardNight night = nights.findById(nightId).orElse(null);
        if (night == null || nights.markAsked(nightId, access.now(), access.now().minus(ASK_AFTER)) == 0) return;
        Set<Long> userIds = nights.findUserIdsWhoPlayed(nightId);
        if (!userIds.isEmpty()) events.publishEvent(new BoardNightIdleEvent(night.getLeagueId(), userIds));
        leagues.findById(night.getLeagueId()).ifPresent(access::changed);
    }

    /** Nadie ha contestado: se cierra, salvo que justo ahora hayan apuntado algo. */
    @Transactional
    public void closeIdle(Long nightId) {
        BoardNight night = nights.findById(nightId).orElse(null);
        if (night == null) return;
        // Con las partidas bloqueadas ya no puede entrar otro apunte: se vuelve a mirar si alguien acaba de hacerlo.
        matches.findPlayingWithLock(nightId);
        entityManager.refresh(night);
        if (night.getClosedAt() != null || night.getActiveAt() == null
                || night.getActiveAt().isAfter(access.now().minus(CLOSE_AFTER))) return;
        close(night);
        leagues.findById(night.getLeagueId()).ifPresent(access::changed);
    }
}
