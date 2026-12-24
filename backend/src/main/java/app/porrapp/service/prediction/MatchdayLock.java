package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Sport;
import app.porrapp.model.Team;
import app.porrapp.service.sync.EventRounds;
import app.porrapp.util.AppTime;
import app.porrapp.util.MatchRound;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/**
 * Cuándo se cierra cada partido de una liga por jornadas: al empezar el propio partido, al empezar el
 * primer partido de su día o al empezar el primero de su jornada; siempre menos el margen elegido. Un partido
 * jugado mucho antes que el grueso de su jornada se cierra solo y no arrastra a los demás.
 */
public final class MatchdayLock {
    private MatchdayLock() {}

    /** Más de una semana antes que el grueso de su jornada: el partido se ha adelantado. */
    static final Duration EARLY_GAP = Duration.ofDays(7);
    /** Como mucho uno de cada tres: si son más, no son adelantados sino aplazados los otros. */
    private static final int EARLY_SHARE = 3;

    /** Modo efectivo: las ligas creadas antes de poder elegir cierran partido a partido. */
    public static PredictionLockMode mode(Edition edition) {
        PredictionLockMode mode = edition == null ? null : edition.getLockMode();
        return mode == PredictionLockMode.PER_DAY || mode == PredictionLockMode.PER_ROUND
                ? mode : PredictionLockMode.PER_MATCH;
    }

    /** Si el cierre de un partido depende de otros (su día o su jornada). */
    public static boolean needsWholeCalendar(Edition edition) {
        return mode(edition) != PredictionLockMode.PER_MATCH;
    }

    /**
     * Cierre de cada partido de {@code matches}; los que no tienen fecha no aparecen.
     *
     * @param calendar todos los partidos de la liga (su competición o los elegidos) si el modo agrupa
     *                 partidos; si no, basta con
     *                 los mismos {@code matches}
     */
    public static Map<Long, Instant> lockTimes(Edition edition, List<Match> matches, List<Match> calendar) {
        List<Match> group = needsWholeCalendar(edition) ? calendar : List.of();
        if (!LockHistory.anyMoved(matches) && !LockHistory.anyMoved(group)) return currentLockTimes(edition, matches, calendar);
        // Lo que ya se cerró con una fecha anterior sigue cerrado: se repasan los cambios sobre todos los partidos.
        List<Match> all = new ArrayList<>(group);
        java.util.Set<Long> ids = group.stream().map(Match::getId).collect(java.util.stream.Collectors.toSet());
        matches.stream().filter(match -> match.getId() == null || !ids.contains(match.getId())).forEach(all::add);
        List<Instant> locks = LockHistory.locks(all, edition == null ? null : edition.getCreatedAt(), view -> {
            Map<Long, Instant> current = currentLockTimes(edition, view, view.subList(0, group.size()));
            return view.stream().map(match -> current.get(match.getId())).toList();
        });
        java.util.Set<Long> wanted = matches.stream().map(Match::getId).collect(java.util.stream.Collectors.toSet());
        Map<Long, Instant> result = new HashMap<>();
        for (int i = 0; i < all.size(); i++) {
            Long id = all.get(i).getId();
            if (id != null && locks.get(i) != null && wanted.contains(id)) result.put(id, locks.get(i));
        }
        return result;
    }

    /** {@link #lockTimes} solo con las fechas que tienen ahora los partidos. */
    private static Map<Long, Instant> currentLockTimes(Edition edition, List<Match> matches, List<Match> calendar) {
        PredictionLockMode mode = mode(edition);
        int offset = edition == null ? 0 : Math.max(0, edition.getLockOffsetMinutes());
        Function<Match, Object> key = groupKey(edition);
        Map<Object, List<Match>> groups = new HashMap<>();
        for (Match match : mode == PredictionLockMode.PER_MATCH ? matches : calendar) {
            if (match.getMatchDate() == null) continue;
            groups.computeIfAbsent(key.apply(match), group -> new ArrayList<>()).add(match);
        }
        Instant since = edition == null ? null : edition.getEarlyMatchesSince();
        Map<Object, Instant> first = new HashMap<>();
        groups.forEach((group, round) -> first.put(group, mode == PredictionLockMode.PER_ROUND
                ? roundStart(round, offset, since) : earliest(round)));
        Map<Long, Instant> locks = new HashMap<>();
        for (Match match : matches) {
            if (match.getMatchDate() == null || match.getId() == null) continue;
            Instant start = first.getOrDefault(key.apply(match), match.getMatchDate());
            // Un partido adelantado nunca se cierra después de empezar.
            if (match.getMatchDate().isBefore(start)) start = match.getMatchDate();
            locks.put(match.getId(), start.minus(offset, ChronoUnit.MINUTES));
        }
        return locks;
    }

    /**
     * Empiece de una jornada: su primer partido, sin contar los adelantados (más de {@link #EARLY_GAP} antes que el
     * grueso). En las eliminatorias a doble partido la ida nunca es un adelantado de la vuelta. Si con el primer
     * partido la jornada ya se había cerrado antes de {@code since}, sigue cerrada.
     */
    private static Instant roundStart(List<Match> round, int offset, Instant since) {
        Instant earliest = earliest(round);
        if (round.stream().anyMatch(match -> EventRounds.isKnockout(match.getRound()))) return earliest;
        if (since != null && !earliest.minus(offset, ChronoUnit.MINUTES).isAfter(since)) return earliest;
        List<Instant> dates = round.stream().map(Match::getMatchDate).sorted().toList();
        Instant bulk = dates.get(dates.size() / EARLY_SHARE);
        return dates.stream().filter(date -> !date.isBefore(bulk.minus(EARLY_GAP))).findFirst().orElse(earliest);
    }

    private static Instant earliest(List<Match> matches) {
        return matches.stream().map(Match::getMatchDate).min(Comparator.naturalOrder()).orElseThrow();
    }

    /**
     * Grupo de partidos que se cierran juntos: el mismo partido, el mismo día o la misma jornada (la de
     * la liga: en una que junta varias competiciones, la semana).
     */
    public static Function<Match, Object> groupKey(Edition edition) {
        return switch (mode(edition)) {
            case PER_DAY -> match -> AppTime.day(match.getMatchDate());
            case PER_ROUND -> match -> MatchRound.label(edition, match);
            default -> Match::getId;
        };
    }

    /**
     * Al partido aún le falta un rival («Por definir»): no se puede predecir hasta que la sincronización
     * rellene los dos equipos (o jugadores), y entonces se abre solo.
     */
    public static boolean awaitingTeams(Match match) {
        return Team.isPlaceholder(match.getHomeTeam()) || Team.isPlaceholder(match.getAwayTeam());
    }

    /** Motivo del cierre de un partido al que aún le falta un rival. */
    public static String awaitingTeamsReason(Match match) {
        String who = Sport.isMma(match.getCompetition()) ? "los dos luchadores"
                : Sport.isTennis(match.getCompetition()) ? "los dos jugadores" : "los dos equipos";
        return "Se abre cuando se conozcan " + who;
    }

    /** Por qué un partido no admite predicciones (o {@link #OPEN} si las admite). */
    public enum Closure {
        OPEN, EDITION_LOCKED, FINISHED, STATUS, DEADLINE;

        public boolean isClosed() {
            return this != OPEN;
        }
    }

    /**
     * Regla única de cierre de un partido: la inscripción de la liga cerrada, el partido terminado, un estado que
     * no admite predicciones (cancelado, aplazado...) o un plazo ya vencido ({@code lockAt}, que puede ser null si
     * no hay plazo). El orden fija el motivo que se muestra cuando se cumplen varias a la vez. Que aún falte un
     * rival ({@link #awaitingTeams}) es aparte: no es un cierre definitivo, el partido se abre solo.
     */
    public static Closure closure(Edition edition, Match match, Instant lockAt, Instant now) {
        if (edition != null && edition.isLocked()) return Closure.EDITION_LOCKED;
        if (Boolean.TRUE.equals(match.getFinished())) return Closure.FINISHED;
        if (match.getStatus() != null && !match.getStatus().isOpenForPrediction()) return Closure.STATUS;
        if (lockAt != null && !lockAt.isAfter(now)) return Closure.DEADLINE;
        return Closure.OPEN;
    }

    /** Motivo del cierre de un partido cuyo plazo ya ha pasado. */
    public static String reason(Edition edition, Match match, Instant now) {
        if (match.getMatchDate() != null && !match.getMatchDate().isAfter(now)) return "El partido ya ha comenzado";
        return switch (mode(edition)) {
            case PER_DAY -> "Las predicciones de este día ya están cerradas";
            // Con varias competiciones la jornada es la semana; en la NFL, también.
            case PER_ROUND -> edition != null && (edition.isMultiCompetition()
                    && !app.porrapp.model.Sport.isTennis(edition.getCompetition())
                    || edition.getCompetition() != null
                    && app.porrapp.sports.NflSchedule.isNfl(edition.getCompetition().getExternalId()))
                    ? "Las predicciones de esta semana ya están cerradas"
                    : "Las predicciones de esta jornada ya están cerradas";
            default -> "El plazo de predicción de este partido ha terminado";
        };
    }
}
