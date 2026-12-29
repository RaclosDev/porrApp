package app.porrapp.service.prediction;

import app.porrapp.dto.LockClosing;
import app.porrapp.dto.MatchChangeEffect;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchDateChange;
import app.porrapp.model.PoolFormat;
import app.porrapp.repository.MatchDateChangeRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.PredictionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Lo ya cerrado enseña las predicciones de todos: nadie puede volver a abrirlo para cambiar la suya sabiendo las
 * demás. El margen o el criterio de cierre no lo reabren nunca. Mover la fecha de un partido sí, porque hay
 * aplazamientos de verdad, pero quien la mueve se queda con la predicción que tenía y se avisa al resto.
 */
@Component
@RequiredArgsConstructor
public class ReopeningGuard {

    private final MatchSelectionService matchSelectionService;
    private final MatchPredictionRepository matchPredictions;
    private final PredictionRepository predictions;
    private final MatchDateChangeRepository dateChanges;
    private final CustomLockService lockService;
    private final ApplicationEventPublisher events;

    /**
     * Lo que hay cerrado y abierto en una liga en un momento dado.
     *
     * @param closed  partidos con predicciones ya cerrados
     * @param open    partidos con predicciones aún abiertos
     * @param bracket cierre del cuadro, o null si la liga no tiene
     */
    record Snapshot(Set<Long> closed, Set<Long> open, CustomLockService.LockState bracket) {
        static final Snapshot NOTHING = new Snapshot(Set.of(), Set.of(), null);
    }

    /** Todo lo cerrado de una liga, tenga o no predicciones; {@code bracket} es null si no tiene cuadro. */
    record Closed(Set<Long> matches, CustomLockService.LockState bracket) {
        /** Lo que en {@code before} seguía abierto; {@code reversible} si se podría volver a abrir. */
        LockClosing since(Closed before, boolean reversible) {
            int newMatches = (int) matches.stream().filter(id -> !before.matches().contains(id)).count();
            if (bracket == null || before.bracket() == null) return new LockClosing(newMatches, 0, 0, false, reversible);
            int ties = 0;
            for (int round = 0; round < bracket.picks().size(); round++) {
                for (int index = 0; index < bracket.picks().get(round).size(); index++) {
                    if (bracket.pickLocked(round, index) && !before.bracket().pickLocked(round, index)) ties++;
                }
            }
            int groups = (int) bracket.groups().stream().filter(group -> !before.bracket().groupLocked(group)).count();
            return new LockClosing(newMatches, ties, groups,
                    bracket.standingsLocked() && !before.bracket().standingsLocked(), reversible);
        }
    }

    Closed closed(Edition edition) {
        Set<Long> closed = new HashSet<>();
        if (PoolFormat.takesMatchPredictions(edition.getPoolFormat())) {
            Instant now = Instant.now();
            List<Match> calendar = matchSelectionService.leagueCalendar(edition);
            Map<Long, Instant> locks = MatchdayLock.lockTimes(edition, calendar, calendar);
            calendar.stream().filter(match -> MatchSelectionService.startedOrClosed(match, locks.get(match.getId()), now))
                    .forEach(match -> closed.add(match.getId()));
        }
        return new Closed(closed, PoolFormat.isMatchBased(edition.getPoolFormat()) ? null : lockService.state(edition));
    }

    /** Sin predicciones no hay nada que proteger. */
    Snapshot snapshot(Edition edition) {
        if (edition.getLeague() == null || !predictions.existsByEditionLeagueId(edition.getLeague().getId())) {
            return Snapshot.NOTHING;
        }
        Set<Long> closed = new HashSet<>();
        Set<Long> open = new HashSet<>();
        if (PoolFormat.takesMatchPredictions(edition.getPoolFormat())) {
            Instant now = Instant.now();
            List<Match> calendar = matchSelectionService.leagueCalendar(edition);
            Map<Long, Instant> locks = MatchdayLock.lockTimes(edition, calendar, calendar);
            Set<Long> predicted = matchPredictions.countByMatchForEdition(edition.getId()).stream()
                    .map(row -> (Long) row[0]).collect(java.util.stream.Collectors.toSet());
            for (Match match : calendar) {
                if (!predicted.contains(match.getId())) continue;
                (MatchSelectionService.startedOrClosed(match, locks.get(match.getId()), now) ? closed : open)
                        .add(match.getId());
            }
        }
        return new Snapshot(closed, open, PoolFormat.isMatchBased(edition.getPoolFormat()) ? null : lockService.state(edition));
    }

    /** Pasar de {@code before} a {@code after} abre algo ya cerrado con predicciones. */
    static boolean reopens(Snapshot before, Snapshot after) {
        return before.closed().stream().anyMatch(after.open()::contains) || reopened(before.bracket(), after.bracket());
    }

    /** Falla si el cambio hecho desde {@code before} reabre algo ya cerrado. */
    void requireNothingReopened(Snapshot before, Edition edition) {
        if (before == Snapshot.NOTHING) return;
        if (reopens(before, snapshot(edition))) {
            throw BusinessException.conflict(
                    "Con ese cambio se volverían a abrir predicciones ya cerradas, que ya se ven. Inténtalo cuando se jueguen");
        }
    }

    /**
     * Tras mover la fecha de {@code match}: anota a quien la ha movido en los partidos que se han cerrado o reabierto
     * con ello y, si algo se ha reabierto, avisa a los demás.
     *
     * @param tiesFilled alguien ha rellenado el cuadro; si no, al cerrarse un cruce no se ha visto nada de nadie
     */
    void dateMoved(Snapshot before, Edition edition, Match match, Long userId, boolean tiesFilled) {
        Moved moved = moved(before, edition, match, tiesFilled);
        Instant changedAt = Instant.now();
        moved.frozen().forEach(id -> dateChanges.save(new MatchDateChange(id, userId, changedAt)));
        if (moved.told()) {
            events.publishEvent(new MatchReopenedEvent(edition.getLeague().getId(), match.getId(), userId));
        }
    }

    /**
     * Lo que ha cambiado al mover un partido.
     *
     * @param frozen partidos que quien lo mueve ya no puede cambiar
     * @param told   algo se ha reabierto: se avisa a los demás
     */
    record Moved(MatchChangeEffect effect, Set<Long> frozen, boolean told) {
    }

    /** Lo mismo que anotaría {@link #dateMoved}, sin guardar nada. */
    Moved moved(Snapshot before, Edition edition, Match match, boolean tiesFilled) {
        if (before == Snapshot.NOTHING) return new Moved(MatchChangeEffect.NONE, Set.of(), false);
        Snapshot after = snapshot(edition);
        Set<Long> reopened = new HashSet<>(before.closed());
        reopened.retainAll(after.open());
        Set<Long> frozen = new HashSet<>(before.open());
        frozen.retainAll(after.closed());
        boolean closes = !frozen.isEmpty();
        frozen.addAll(reopened);
        CustomLockService.LockState was = tiesFilled ? before.bracket() : onlyGroups(before.bracket());
        CustomLockService.LockState now = tiesFilled ? after.bracket() : onlyGroups(after.bracket());
        boolean bracketReopened = reopened(was, now);
        boolean bracketCloses = reopened(now, was);
        if (bracketReopened || bracketCloses) frozen.add(match.getId());
        // Sin cuadros rellenos nadie ha visto nada, pero el cruce vuelve a poder elegirse: también se avisa.
        return new Moved(new MatchChangeEffect(closes || bracketCloses, bracketReopened || !reopened.isEmpty()), frozen,
                bracketReopened || !reopened.isEmpty() || reopened(before.bracket(), after.bracket()));
    }

    /** Partidos cuya predicción ya no puede cambiar esa persona por haber movido su fecha; solo los hay en competiciones propias. */
    public Set<Long> frozenFor(Long userId, Edition edition) {
        Competition competition = edition == null ? null : edition.getCompetition();
        if (userId == null || competition == null || competition.getOwnerLeague() == null) return Set.of();
        return dateChanges.findMatchIds(userId, competition.getId());
    }

    /**
     * Las predicciones de ese cruce o grupo ya se vieron y siguen abiertas: quien lo movió se queda con la suya,
     * y borrarlo para crearlo de nuevo se saltaría ese bloqueo.
     */
    boolean seenWhileOpen(Match match, CustomLockService.LockState bracket) {
        return !bracket.fullyLocked() && dateChanges.existsByMatchId(match.getId());
    }

    /** El cierre sin los cruces: con el cuadro sin rellenar, lo único que se ha podido ver son los grupos. */
    static CustomLockService.LockState onlyGroups(CustomLockService.LockState state) {
        return state == null ? null : new CustomLockService.LockState(state.mode(), state.offsetMinutes(),
                state.lockDate(), state.groups(), List.of(), !state.groups().isEmpty(), false, state.nextLockAt());
    }

    /** Alguna parte del cuadro cerrada en {@code before} está abierta en {@code after}. */
    static boolean reopened(CustomLockService.LockState before, CustomLockService.LockState after) {
        if (before == null || after == null) return false;
        // Cerrado con solo los grupos, que aparezca el cuadro no reabre nada: lo que cuenta son los grupos.
        boolean onlyGroups = before.picks().isEmpty() && !before.groups().isEmpty();
        if (!onlyGroups && before.fullyLocked() && !after.fullyLocked() || before.standingsLocked() && !after.standingsLocked()) return true;
        for (String group : before.groups()) {
            if (!after.groupLocked(group)) return true;
        }
        // Todo sigue cerrado: una casilla que ya no está (un cruce quitado) no se ha reabierto.
        if (after.fullyLocked()) return false;
        for (int round = 0; round < before.picks().size(); round++) {
            for (int index = 0; index < before.picks().get(round).size(); index++) {
                if (before.pickLocked(round, index) && !after.pickLocked(round, index)) return true;
            }
        }
        return false;
    }
}
