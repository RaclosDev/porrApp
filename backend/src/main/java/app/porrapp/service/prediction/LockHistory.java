package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Match;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.function.Function;

/**
 * Cierres cuando el proveedor cambia la hora de un partido oficial. Lo que ya se había cerrado, y por tanto se ha
 * visto, sigue cerrado: solo se abre si su hora nueva es al menos {@link #POSTPONED} posterior a la que tenía al
 * cerrarse (un aplazamiento de verdad). Cuenta lo ocurrido desde que existe la liga.
 */
public final class LockHistory {
    private LockHistory() {}

    static final Duration POSTPONED = Duration.ofHours(6);

    static boolean anyMoved(Collection<Match> matches) {
        return matches.stream().anyMatch(match -> match.getPastDates() != null);
    }

    /**
     * Cierre de cada partido.
     *
     * @param rule cierre de cada partido, en el mismo orden, con las fechas que lleven en ese momento
     */
    static List<Instant> locks(List<Match> matches, Instant since, Function<List<Match>, List<Instant>> rule) {
        if (!anyMoved(matches)) return rule.apply(matches);
        List<Instant> closed = new ArrayList<>(Collections.nCopies(matches.size(), null));
        List<Instant> closedDate = new ArrayList<>(closed);
        for (Instant change : changes(matches, since)) {
            List<Match> before = datesAt(matches, change, true);
            List<Instant> locks = rule.apply(before);
            for (int i = 0; i < matches.size(); i++) {
                if (closed.get(i) == null && locks.get(i) != null && !locks.get(i).isAfter(change)) {
                    closed.set(i, locks.get(i));
                    closedDate.set(i, before.get(i).getMatchDate());
                }
                if (closed.get(i) != null && postponed(closedDate.get(i), dateAt(matches.get(i), change, false))) {
                    closed.set(i, null);
                }
            }
        }
        List<Instant> locks = new ArrayList<>(rule.apply(matches));
        for (int i = 0; i < locks.size(); i++) {
            if (closed.get(i) != null) locks.set(i, closed.get(i));
        }
        return locks;
    }

    /** Un único cierre que depende de varios partidos (el primero de la competición, de una fase...). */
    public static Instant lock(List<Match> matches, Instant since, Function<List<Match>, Instant> rule) {
        Instant closed = null;
        for (Instant change : changes(matches, since)) {
            if (closed == null) {
                Instant lock = rule.apply(datesAt(matches, change, true));
                if (lock != null && !lock.isAfter(change)) closed = lock;
            }
            if (closed == null) continue;
            Instant next = rule.apply(datesAt(matches, change, false));
            if (postponed(closed, next)) closed = null;
        }
        return closed != null ? closed : rule.apply(matches);
    }

    /** Cierre de un partido por sí solo, sin contar otros; null si no tiene fecha. */
    public static Instant ownLock(Match match, Edition edition, int offsetMinutes) {
        return lock(List.of(match), edition == null ? null : edition.getCreatedAt(),
                view -> minus(view.get(0).getMatchDate(), offsetMinutes));
    }

    /** Cierre de los cruces de una ronda: todos con el primero o, si no, cada uno por su cuenta. */
    public static List<Instant> roundLocks(List<Match> ties, Edition edition, boolean perRound) {
        int offset = edition.getLockOffsetMinutes();
        return locks(ties, edition.getCreatedAt(), view -> {
            Instant first = view.stream().map(Match::getMatchDate).filter(Objects::nonNull)
                    .min(Comparator.naturalOrder()).orElse(null);
            return view.stream().map(tie -> minus(perRound ? first : tie.getMatchDate(), offset))
                    .collect(java.util.stream.Collectors.toCollection(ArrayList::new));
        });
    }

    private static boolean postponed(Instant from, Instant to) {
        return from != null && to != null && !to.isBefore(from.plus(POSTPONED));
    }

    private static Instant minus(Instant date, int offsetMinutes) {
        return date == null ? null : date.minus(Math.max(0, offsetMinutes), ChronoUnit.MINUTES);
    }

    private static List<Instant> changes(List<Match> matches, Instant since) {
        return matches.stream().flatMap(match -> match.dateChanges().stream()).map(Match.DateChange::changedAt)
                .filter(change -> since == null || change.isAfter(since)).distinct().sorted().toList();
    }

    private static List<Match> datesAt(List<Match> matches, Instant change, boolean before) {
        List<Match> view = new ArrayList<>();
        for (Match match : matches) {
            Instant date = dateAt(match, change, before);
            view.add(Objects.equals(date, match.getMatchDate()) ? match : match.toBuilder().matchDate(date).build());
        }
        return view;
    }

    /** La fecha que tenía un partido justo antes o justo después de un cambio (suyo o de otro). */
    private static Instant dateAt(Match match, Instant change, boolean before) {
        return match.dateChanges().stream()
                .filter(past -> before ? !past.changedAt().isBefore(change) : past.changedAt().isAfter(change))
                .map(Match.DateChange::date).findFirst().orElse(match.getMatchDate());
    }
}
