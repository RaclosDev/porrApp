package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Match;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.stream.Collectors;

/**
 * Con qué partidos se queda una liga al cambiar su selección sin tocar los puntos de nadie: los cerrados con
 * predicciones no salen, y ninguno se reabre ni se cierra antes de tiempo por mover los demás.
 */
final class SelectionChange {

    private final Edition edition;
    private final List<Match> calendar;
    private final Predicate<Match> before;
    private final Map<Long, Instant> beforeLocks;
    private final Map<Long, Integer> predictions;
    private final Instant now;
    private final Map<Long, Match> wanted = new LinkedHashMap<>();
    private int kept;

    /**
     * @param edition     la liga tal como queda (con sus jornadas nuevas)
     * @param calendar    partidos de las competiciones de antes y de después
     * @param before      si un partido entraba en la liga
     * @param requested   si se pide que entre
     * @param beforeLocks cierre de cada partido con la selección de antes
     * @param predictions predicciones que tiene cada partido en la liga
     */
    SelectionChange(Edition edition, List<Match> calendar, Predicate<Match> before, Predicate<Match> requested,
                    Map<Long, Instant> beforeLocks, Map<Long, Integer> predictions, Instant now) {
        this.edition = edition;
        this.calendar = calendar;
        this.before = before;
        this.beforeLocks = beforeLocks;
        this.predictions = predictions;
        this.now = now;
        for (Match match : calendar) {
            if (requested.test(match)) {
                wanted.put(match.getId(), match);
            } else if (before.test(match) && isPredicted(match) && wasClosed(match)) {
                // Ya cerrado con predicciones: quitarlo cambiaría la clasificación.
                keep(match);
            }
        }
        settleLocks();
    }

    /** Partidos que quedan en la liga. */
    Map<Long, Match> matches() {
        return wanted;
    }

    /** Cuántos se pedía quitar y se han quedado. */
    int kept() {
        return kept;
    }

    /** Los que salen teniendo predicciones: solo pueden estar abiertos, así que aún no daban puntos. */
    Set<Long> removedWithPredictions() {
        return calendar.stream()
                .filter(match -> before.test(match) && !wanted.containsKey(match.getId()) && isPredicted(match))
                .map(Match::getId)
                .collect(Collectors.toSet());
    }

    /**
     * Con cierre por día o por jornada, quitar o añadir partidos mueve el cierre de los demás del grupo. Nunca se
     * reabre un partido con predicciones (ya se ven las de los demás) ni se cierra antes de tiempo uno abierto:
     * se conservan los quitados o se descartan los añadidos culpables, hasta que nada cambia.
     */
    private void settleLocks() {
        Function<Match, Object> group = MatchdayLock.groupKey(edition);
        boolean changed = true;
        while (changed) {
            changed = false;
            Map<Long, Instant> afterLocks = MatchdayLock.lockTimes(edition, calendar, List.copyOf(wanted.values()));
            Set<Object> reopened = new HashSet<>();
            Set<Object> closedEarly = new HashSet<>();
            for (Match match : wanted.values()) {
                if (!before.test(match)) continue;
                boolean closedBefore = wasClosed(match);
                boolean closedAfter = MatchSelectionService.startedOrClosed(match, afterLocks.get(match.getId()), now);
                if (closedBefore && !closedAfter && isPredicted(match)) reopened.add(group.apply(match));
                if (!closedBefore && closedAfter) closedEarly.add(group.apply(match));
            }
            for (Match match : calendar) {
                Object key = group.apply(match);
                boolean in = wanted.containsKey(match.getId());
                if (!in && before.test(match) && reopened.contains(key) && wasClosed(match)) {
                    keep(match);
                    changed = true;
                } else if (in && !before.test(match) && closedEarly.contains(key)
                        && MatchSelectionService.startedOrClosed(match, ownLock(match), now)) {
                    wanted.remove(match.getId());
                    changed = true;
                }
            }
        }
    }

    private void keep(Match match) {
        wanted.put(match.getId(), match);
        kept++;
    }

    private boolean isPredicted(Match match) {
        return predictions.getOrDefault(match.getId(), 0) > 0;
    }

    private boolean wasClosed(Match match) {
        return MatchSelectionService.startedOrClosed(match, beforeLocks.get(match.getId()), now);
    }

    /** Cierre del partido por sí solo, sin contar el resto de su día o su jornada. */
    private Instant ownLock(Match match) {
        return match.getMatchDate() == null ? null
                : match.getMatchDate().minus(Math.max(0, edition.getLockOffsetMinutes()), ChronoUnit.MINUTES);
    }
}
