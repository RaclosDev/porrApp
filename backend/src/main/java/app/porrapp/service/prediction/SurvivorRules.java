package app.porrapp.service.prediction;

import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Prediction;
import app.porrapp.model.SurvivorLeftPick;
import app.porrapp.model.Team;
import app.porrapp.model.Edition;
import app.porrapp.scoring.MatchScoreResult;
import app.porrapp.scoring.ScoringRuleSet;

import app.porrapp.util.MatchRound;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Reglas del modo superviviente. Cada elección es una predicción de partido con signo "1" (gana el
 * local) o "2" (gana el visitante). Si su equipo gana, supera la jornada; si pierde o empata (salvo que la
 * liga diga que el empate salva), o si no elige, gasta una vida, y sin vidas queda eliminado. El
 * administrador fija los puntos por jornada, las vidas y si el empate salva ({@link Settings}).
 */
public final class SurvivorRules {
    private SurvivorRules() {}

    /**
     * Reglas de una liga superviviente.
     *
     * @param roundPoints  puntos por jornada superada
     * @param lives        fallos que aguanta cada participante (1: el primero lo elimina)
     * @param drawSurvives un empate de su equipo cuenta como jornada superada
     */
    public record Settings(int roundPoints, int lives, boolean drawSurvives) {
        public static final Settings DEFAULT = new Settings(1, 1, false);

        public static Settings of(ScoringRuleSet rules) {
            if (rules == null) return DEFAULT;
            return new Settings(Math.max(0, rules.getSurvivorRoundPoints()), Math.max(1, rules.getSurvivorLives()),
                    rules.getSurvivorDrawSurvives() == 1);
        }

        public static Settings of(Edition edition) {
            return of(ScoringRuleSet.forEdition(edition));
        }
    }

    /** Equipo elegido, o null si el signo no es una elección válida. */
    public static Team pickedTeam(String sign, Match match) {
        if (match == null) return null;
        if ("1".equals(sign)) return match.getHomeTeam();
        if ("2".equals(sign)) return match.getAwayTeam();
        return null;
    }

    public static Team pickedTeam(MatchPrediction pick) {
        return pick == null ? null : pickedTeam(pick.getPredictionSign(), pick.getMatch());
    }

    /** Puntos de una elección con el marcador actual (provisional mientras el partido sigue en juego). */
    public static MatchScoreResult score(String sign, Integer home, Integer away, Team team) {
        return score(sign, home, away, team, Settings.DEFAULT);
    }

    public static MatchScoreResult score(String sign, Integer home, Integer away, Team team, Settings settings) {
        String name = team != null && team.getName() != null ? team.getName() : "Tu equipo";
        if (home == null || away == null || !("1".equals(sign) || "2".equals(sign))) {
            return MatchScoreResult.zero("Sin elección");
        }
        boolean won = "1".equals(sign) ? home > away : away > home;
        if (won) return new MatchScoreResult(settings.roundPoints(), false, true, false, name + " gana: sobrevives");
        if (home.equals(away) && settings.drawSurvives()) {
            return new MatchScoreResult(settings.roundPoints(), false, true, false, name + " empata: sigues vivo");
        }
        return MatchScoreResult.zero(name + (settings.lives() > 1 ? " no gana: pierdes una vida" : " no gana: eliminado"));
    }

    /** Si la elección está decidida y supera la jornada (gana o, si la liga lo permite, empata). */
    static boolean survives(MatchPrediction pick, Settings settings) {
        Match match = pick.getMatch();
        return isDecided(match) && score(pick.getPredictionSign(), match.getHomeScore(), match.getAwayScore(),
                pickedTeam(pick), settings).correctSign();
    }

    /** Solo un partido terminado con marcador elimina o hace sobrevivir. */
    static boolean isDecided(Match match) {
        return match != null && Boolean.TRUE.equals(match.getFinished())
                && match.getHomeScore() != null && match.getAwayScore() != null;
    }

    /**
     * Situación de un participante: jornadas superadas hasta quedarse sin vidas y si ya está eliminado.
     *
     * @param eliminatedAt    cuándo cayó (su partido, o el último partido de la jornada que no eligió);
     *                        null si sigue vivo
     * @param eliminatedRound jornada en que cayó, o null si sigue vivo
     * @param missed          cayó por no elegir equipo en una jornada
     * @param livesLeft       vidas que le quedan (0 si está eliminado)
     */
    public record Standing(int survived, boolean eliminated, Instant eliminatedAt, String eliminatedRound,
                           boolean missed, int livesLeft) {
        static Standing alive(int survived, int livesLeft) {
            return new Standing(survived, false, null, null, false, livesLeft);
        }
    }

    /** Situación teniendo en cuenta solo las elecciones hechas (sin calendario no hay jornadas sin elegir). */
    public static Standing standing(List<MatchPrediction> picks) {
        return standing(picks, List.of(), null, null, Settings.DEFAULT);
    }

    public static Standing standing(List<MatchPrediction> picks, List<Match> calendar, Instant startAt, Instant now) {
        return standing(picks, calendar, startAt, now, Settings.DEFAULT);
    }

    /**
     * Situación de un participante recorriendo las jornadas según se decidieron: caer en un partido aplazado no
     * quita las superadas mientras tanto. Una jornada con elección suma si
     * la supera y gasta una vida si no. Una jornada sin elección gasta una vida en cuanto han empezado
     * todos sus partidos (ya no se puede elegir), salvo que empezara antes de que el participante
     * entrase en la liga o que no se juegue ninguno. Sin vidas, queda eliminado.
     *
     * @param calendar partidos de la competición; vacío para no contar las jornadas sin elegir
     * @param startAt  desde cuándo juega el participante (al unirse a la liga); null para no contarlas
     * @param now      momento de la comprobación
     */
    public static Standing standing(List<MatchPrediction> picks, List<Match> calendar, Instant startAt, Instant now,
                                    Settings settings) {
        return standing(picks, calendar, startAt, now, settings, null);
    }

    /** Cierre de cada partido, el mismo que rechaza una elección: con su margen, y por días o por jornadas si la liga lo usa. */
    public static Map<Long, Instant> locks(Edition edition, List<Match> calendar) {
        return MatchdayLock.lockTimes(edition, calendar, calendar);
    }

    /**
     * Como {@link #standing(List, List, Instant, Instant, Settings)}. Con {@code locks}, una jornada sin elección gasta
     * una vida en cuanto no queda en ella ningún partido que se pueda elegir, aunque falten por jugarse, y no cuenta si
     * había empezado a cerrarse antes de que el participante entrase.
     *
     * @param locks {@link #locks}
     */
    public static Standing standing(List<MatchPrediction> picks, List<Match> calendar, Instant startAt, Instant now,
                                    Settings settings, Map<Long, Instant> locks) {
        return standing(picks, calendar, startAt, now, settings, locks, List.of());
    }

    /**
     * Como {@link #standing(List, List, Instant, Instant, Settings, Map)}, para quien salió de la liga y ha vuelto.
     *
     * @param left lo que se guardó de él al salir ({@link #leaving}): esas jornadas le siguen contando, salvo para
     *             sumar las que ganó
     */
    public static Standing standing(List<MatchPrediction> picks, List<Match> calendar, Instant startAt, Instant now,
                                    Settings settings, Map<Long, Instant> locks, List<SurvivorLeftPick> left) {
        Map<String, List<Match>> rounds = rounds(calendar);
        Map<String, MatchPrediction> pickByRound = byRound(picks);
        Map<String, MatchPrediction> before = left.isEmpty() ? Map.of()
                : byRound(leftPicks(null, picks, left, calendar));
        Set<String> joinedRounds = left.stream().filter(pick -> pick.getMatchId() == null)
                .map(pick -> pick.getId().getRound()).collect(Collectors.toSet());
        pickByRound.putAll(before);
        pickByRound.forEach((round, pick) ->
                rounds.computeIfAbsent(round, key -> new ArrayList<>(List.of(pick.getMatch()))));

        List<Outcome> outcomes = new ArrayList<>();
        rounds.forEach((round, matches) -> {
            MatchPrediction pick = pickByRound.get(round);
            if (pick != null) {
                boolean survives = survives(pick, settings);
                if (isDecided(pick.getMatch()) && !(survives && before.containsKey(round))) {
                    outcomes.add(new Outcome(round, pick.getMatch().getMatchDate(), survives, false));
                }
                return;
            }
            if (matches.stream().noneMatch(SurvivorRules::goesAhead)) return;
            Instant first = locks == null ? firstStart(matches) : firstLock(matches, locks);
            boolean countsForPlayer = joinedRounds.contains(round)
                    || startAt != null && first != null && !first.isBefore(startAt);
            if (!countsForPlayer || now == null) return;
            Instant missedAt = locks == null ? lastStart(matches) : closedAt(matches, locks, now);
            if (missedAt != null && (locks != null || !missedAt.isAfter(now))) {
                outcomes.add(new Outcome(round, missedAt, false, true));
            }
        });
        outcomes.sort(Outcome.BY_DATE);

        int survived = 0;
        int lives = settings.lives();
        for (Outcome outcome : outcomes) {
            if (outcome.survived()) {
                survived++;
            } else if (--lives <= 0) {
                return new Standing(survived, true, outcome.at(), outcome.round(), outcome.missed(), 0);
            }
        }
        return Standing.alive(survived, lives);
    }

    /** Partidos de cada jornada, sin los que aún no tienen ningún equipo. */
    private static Map<String, List<Match>> rounds(List<Match> calendar) {
        Map<String, List<Match>> rounds = new LinkedHashMap<>();
        for (Match match : calendar) {
            if (match == null || (Team.isPlaceholder(match.getHomeTeam()) && Team.isPlaceholder(match.getAwayTeam()))) {
                continue;
            }
            rounds.computeIfAbsent(MatchRound.label(match), key -> new ArrayList<>()).add(match);
        }
        return rounds;
    }

    private static Map<String, MatchPrediction> byRound(List<MatchPrediction> picks) {
        Map<String, MatchPrediction> byRound = new HashMap<>();
        for (MatchPrediction pick : picks) {
            if (pick != null && pick.getMatch() != null) byRound.putIfAbsent(MatchRound.label(pick.getMatch()), pick);
        }
        return byRound;
    }

    /**
     * Lo elegido antes de salir de la liga, como elecciones sin guardar. No sale una jornada que ya tenga una nueva:
     * solo se puede si su partido se volvió a abrir.
     *
     * @param matches donde buscar sus partidos
     */
    static List<MatchPrediction> leftPicks(Edition edition, Collection<MatchPrediction> picks,
                                           List<SurvivorLeftPick> left, Collection<Match> matches) {
        if (left.isEmpty()) return List.of();
        Set<String> picked = byRound(List.copyOf(picks)).keySet();
        Map<Long, String> signs = left.stream().filter(pick -> pick.getMatchId() != null)
                .collect(Collectors.toMap(SurvivorLeftPick::getMatchId, SurvivorLeftPick::getSign, (a, b) -> a));
        Prediction gone = Prediction.builder().edition(edition).build();
        return matches.stream()
                .filter(match -> match != null && signs.containsKey(match.getId()))
                .filter(match -> !picked.contains(MatchRound.label(match)))
                .map(match -> MatchPrediction.builder().prediction(gone).match(match)
                        .predictionSign(signs.get(match.getId())).build())
                .toList();
    }

    /**
     * Lo que se guarda de quien sale: cada elección ya cerrada, y sin elección las jornadas que le cuentan y ya han
     * empezado a cerrarse. Lo que traía de una salida anterior se queda, salvo que haya elegido después.
     */
    static Collection<SurvivorLeftPick> leaving(Edition edition, Long userId, List<MatchPrediction> picks,
                                                List<Match> calendar, Instant startAt, Instant now,
                                                List<SurvivorLeftPick> left) {
        Map<Long, Instant> locks = locks(edition, calendar);
        Map<String, MatchPrediction> pickByRound = byRound(picks);
        Map<String, SurvivorLeftPick> kept = new LinkedHashMap<>();
        left.forEach(pick -> kept.put(pick.getId().getRound(), pick));
        rounds(calendar).forEach((round, matches) -> {
            SurvivorLeftPick.Key key = new SurvivorLeftPick.Key(edition.getLeague().getId(), userId, round);
            MatchPrediction pick = pickByRound.get(round);
            if (pick != null && MatchdayLock.closure(edition, pick.getMatch(), locks.get(pick.getMatch().getId()), now)
                    .isClosed()) {
                kept.put(round, new SurvivorLeftPick(key, pick.getMatch().getId(), pick.getPredictionSign()));
                return;
            }
            Instant first = firstLock(matches, locks);
            if (startAt != null && first != null && !first.isBefore(startAt) && !first.isAfter(now)) {
                kept.putIfAbsent(round, new SurvivorLeftPick(key, null, null));
            }
        });
        return kept.values();
    }

    /** Cómo acabó una jornada para un participante, y cuándo se supo. */
    private record Outcome(String round, Instant at, boolean survived, boolean missed) {
        /** A la misma hora, antes lo superado: es lo que cuenta el desglose por jornada. */
        static final Comparator<Outcome> BY_DATE = Comparator
                .comparing(Outcome::at, Comparator.nullsLast(Comparator.<Instant>naturalOrder()))
                .thenComparing(outcome -> !outcome.survived());
    }

    /** Cancelado, o aplazado y sin fecha nueva, no se juega: una jornada entera así no le gasta la vida a nadie. */
    private static boolean goesAhead(Match match) {
        return match.getStatus() != MatchStatusNormalized.CANCELLED && match.getStatus() != MatchStatusNormalized.POSTPONED;
    }

    private static Instant firstStart(List<Match> matches) {
        return matches.stream().map(Match::getMatchDate).filter(Objects::nonNull)
                .min(Comparator.naturalOrder()).orElse(null);
    }

    private static Instant firstLock(List<Match> matches, Map<Long, Instant> locks) {
        return matches.stream().map(match -> locks.get(match.getId())).filter(Objects::nonNull)
                .min(Comparator.naturalOrder()).orElse(null);
    }

    /**
     * Cuándo se perdió una jornada en la que ya no se puede elegir ningún partido; null si aún queda alguno. Nunca antes
     * de que empiece: con mucho margen se cierra antes de jugarse la anterior, que sigue contando.
     */
    private static Instant closedAt(List<Match> matches, Map<Long, Instant> locks, Instant now) {
        if (matches.stream().anyMatch(match ->
                !MatchdayLock.closure(null, match, locks.get(match.getId()), now).isClosed())) {
            return null;
        }
        Instant start = firstStart(matches);
        return matches.stream().filter(SurvivorRules::goesAhead).map(match -> locks.get(match.getId()))
                .filter(lock -> lock != null && (start == null || lock.isAfter(start)))
                .max(Comparator.naturalOrder()).orElse(start);
    }

    /** Inicio del último partido de la jornada; null si alguno no tiene fecha (aún se podría elegir). */
    private static Instant lastStart(List<Match> matches) {
        if (matches.stream().anyMatch(match -> match.getMatchDate() == null)) return null;
        return matches.stream().map(Match::getMatchDate).max(Comparator.naturalOrder()).orElse(null);
    }
}
