package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO.Rules;
import app.porrapp.dto.BoardDTO.SideState;
import app.porrapp.dto.BoardDTO.State;
import app.porrapp.dto.BoardDTO.Value;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Las reglas de las siete hojas en un solo sitio, sin base de datos: dado el juego, los lados y los apuntes,
 * calcula los totales, quién está eliminado, si la partida ha acabado, los puestos y los puntos de liga.
 * Lo usan el servicio al apuntar y al terminar, y la API lo devuelve para que el frontend no calcule nada.
 */
public final class BoardRules {

    public static final String WINNER = "WINNER";
    public static final String ROUND_WINS = "ROUND_WINS";
    public static final String ROUND_POINTS = "ROUND_POINTS";
    public static final String SETS = "SETS";
    public static final String FINAL = "FINAL";
    public static final String VERSUS = "VERSUS";
    public static final String COOP = "COOP";
    public static final List<String> SHEETS = List.of(WINNER, ROUND_WINS, ROUND_POINTS, SETS, FINAL, VERSUS, COOP);

    /** Puntos de liga por defecto: 1.º 3, 2.º 1, el resto 0; con dos lados solo suma el ganador. */
    public static final List<Integer> DEFAULT_LEAGUE_POINTS = List.of(3, 1);
    static final int MAX_MANUAL_POINTS = 100;
    static final int MAX_GAME_POINTS = 100_000;
    public static final int DEFAULT_DRAW_POINTS = 1;

    private BoardRules() {
    }

    /** Un apunte: los valores de cada lado. */
    public record EntryInput(List<Value> values) {
    }

    /** El resultado: estado de la partida, juego al que pertenece cada apunte y puntos de liga por lado. */
    public record Outcome(State state, List<Integer> entrySets, Map<Long, Integer> leaguePoints) {

        public SideState side(Long sideId) {
            return state.sides().stream().filter(side -> side.sideId().equals(sideId)).findFirst().orElseThrow();
        }
    }

    /** Hojas de una sola anotación: la partida acaba en cuanto se apunta el resultado. */
    public static boolean singleShot(String sheet, Rules rules) {
        return WINNER.equals(sheet) || FINAL.equals(sheet) || COOP.equals(sheet)
                || (VERSUS.equals(sheet) && rules.target() == null);
    }

    /**
     * Los puntos del juego valen como puntos de liga, salvo en las hojas que suman puntos y gana quien menos
     * hace (o el más rápido): ahí el último se llevaría más que el primero.
     */
    static boolean gamePointsRankWell(String sheet, Rules rules) {
        boolean totals = ROUND_POINTS.equals(sheet) || FINAL.equals(sheet);
        return !totals || !rules.low() || "ELIMINATION".equals(rules.mode());
    }

    public static Outcome evaluate(String sheet, Rules rules, List<Long> sideIds, List<EntryInput> entries) {
        return evaluate(sheet, rules, sideIds, entries, Map.of());
    }

    public static Outcome evaluate(String sheet, Rules rules, List<Long> sideIds, List<EntryInput> entries,
                                   Map<Long, Integer> manualPlacements) {
        return evaluate(sheet, rules, sideIds, entries, manualPlacements, Map.of());
    }

    /**
     * @param manualPlacements puestos fijados a mano por el administrador (lado → puesto); mandan sobre las reglas
     * @param manualPoints     puntos de liga repartidos a mano (lado → puntos), para los juegos que lo piden
     */
    public static Outcome evaluate(String sheet, Rules rules, List<Long> sideIds, List<EntryInput> entries,
                                   Map<Long, Integer> manualPlacements, Map<Long, Integer> manualPoints) {
        Rules r = rules == null ? Rules.empty() : rules;
        Calc calc = new Calc(sideIds);
        for (EntryInput entry : entries) calc.sumExtras(entry);
        switch (sheet) {
            case ROUND_WINS -> roundWins(r, calc, entries);
            case ROUND_POINTS -> roundPoints(r, calc, entries);
            case SETS -> sets(r, calc, entries);
            case FINAL -> finalScore(r, calc, entries);
            case VERSUS -> versus(r, calc, entries);
            case COOP -> coop(calc, entries);
            default -> winner(calc, entries);
        }
        if (manualPlacements != null && !manualPlacements.isEmpty()) {
            for (Long id : sideIds) {
                Integer placement = manualPlacements.get(id);
                if (placement != null && placement > 0) calc.placement.put(id, placement);
            }
        }
        // Con los puntos de liga repartidos a mano, el puesto lo dan esos puntos. Entre dos, si reciben los mismos
        // (o ninguno), manda el marcador: un 5-3 no es un empate y una eliminatoria tiene que poder seguir.
        if ("MANUAL".equals(r.system()) && manualPoints != null && !manualPoints.isEmpty()
                && (manualPlacements == null || manualPlacements.isEmpty())) {
            Map<Long, Integer> given = manualPoints;
            Map<Long, Integer> scored = sideIds.size() == 2 ? new HashMap<>(calc.placement) : Map.of();
            calc.rankBy(id -> given.getOrDefault(id, 0) * 10L - scored.getOrDefault(id, 1), false);
        }
        boolean draw = sideIds.size() > 1 && !entries.isEmpty()
                && sideIds.stream().allMatch(id -> calc.placement.getOrDefault(id, 1) == 1);
        Map<Long, Integer> leaguePoints = leaguePoints(sheet, r, calc, draw,
                manualPlacements == null || manualPlacements.isEmpty() ? WINNER.equals(sheet)
                        : entries.isEmpty() && manualPlacements.values().stream().allMatch(place -> place <= 2),
                manualPoints == null ? Map.of() : manualPoints);
        List<Long> leaders = entries.isEmpty() ? List.of()
                : sideIds.stream().filter(id -> calc.placement.getOrDefault(id, 1) == 1
                && !(COOP.equals(sheet) && !calc.coopWon)).toList();
        List<SideState> sides = new ArrayList<>();
        // Un enfrentamiento a una sola partida enseña el marcador apuntado (3-1), no quién ganó (1-0).
        boolean scored = VERSUS.equals(sheet) && r.target() == null
                && calc.current.values().stream().anyMatch(value -> nz(value) != 0);
        for (Long id : sideIds) {
            sides.add(new SideState(id, scored ? calc.current.get(id) : calc.total.get(id), calc.current.get(id), calc.wins.get(id),
                    calc.eliminated.getOrDefault(id, false), calc.toTarget.get(id),
                    calc.placement.getOrDefault(id, 1), Map.copyOf(calc.extras.get(id))));
        }
        return new Outcome(new State(sides, calc.finished, calc.reason, calc.currentSet, leaders, draw),
                calc.entrySets, leaguePoints);
    }

    // ---- Hojas ----

    private static void winner(Calc calc, List<EntryInput> entries) {
        if (entries.isEmpty()) return;
        EntryInput last = entries.getLast();
        boolean any = false;
        for (Value value : last.values()) {
            if (value.won() && calc.has(value.sideId())) {
                calc.total.put(value.sideId(), 1L);
                calc.wins.put(value.sideId(), 1);
                any = true;
            }
        }
        if (!any) return;
        calc.rankBy(id -> calc.total.get(id), false);
        calc.finish("RESULT");
    }

    private static void roundWins(Rules rules, Calc calc, List<EntryInput> entries) {
        for (EntryInput entry : entries) {
            for (Value value : entry.values()) {
                if (!calc.has(value.sideId())) continue;
                if (value.won()) calc.add(calc.wins, value.sideId(), 1);
                calc.current.merge(value.sideId(), nz(value.points()), Long::sum);
            }
        }
        for (Long id : calc.sideIds) calc.total.put(id, (long) calc.wins.get(id));
        if (rules.target() != null) {
            for (Long id : calc.sideIds) calc.toTarget.put(id, Math.max(0, rules.target() - calc.total.get(id)));
            if (calc.sideIds.stream().anyMatch(id -> calc.total.get(id) >= rules.target())) calc.finish("TARGET");
        }
        if (rules.rounds() != null && entries.size() >= rules.rounds()) calc.finish("ROUNDS");
        calc.rankBy(id -> calc.total.get(id) * 1_000_000_000L + calc.current.get(id), false);
    }

    private static void roundPoints(Rules rules, Calc calc, List<EntryInput> entries) {
        if ("ELIMINATION".equals(rules.mode())) {
            elimination(calc, entries);
            return;
        }
        boolean low = rules.low();
        boolean out = rules.target() != null && rules.outAtTarget();
        boolean bust = "COUNTDOWN".equals(rules.mode()) && rules.target() != null && !out;
        Map<Long, Integer> outAt = new HashMap<>();
        int number = 0;
        for (EntryInput entry : entries) {
            number++;
            for (Value value : entry.values()) {
                if (!calc.has(value.sideId())) continue;
                long points = nz(value.points());
                // Cuenta atrás a cero (dardos): quien se pasa no resta nada en esa ronda.
                if (bust && calc.total.get(value.sideId()) + points > rules.target()) points = 0;
                calc.total.merge(value.sideId(), points, Long::sum);
                if (value.won()) calc.add(calc.wins, value.sideId(), 1);
            }
            if (out) {
                for (Long id : calc.sideIds) {
                    // Quien se reengancha vuelve por debajo del objetivo y sigue jugando.
                    if (calc.total.get(id) <= rules.target()) outAt.remove(id);
                    else outAt.putIfAbsent(id, number);
                }
            }
        }
        for (Long id : calc.sideIds) {
            calc.current.put(id, calc.total.get(id));
            if (rules.target() != null) calc.toTarget.put(id, rules.target() - calc.total.get(id));
            if (outAt.containsKey(id)) calc.eliminated.put(id, true);
        }
        if (out) {
            long alive = calc.sideIds.stream().filter(id -> !outAt.containsKey(id)).count();
            if (calc.sideIds.size() > 1 && alive <= 1 && !entries.isEmpty()) calc.finish("LAST_STANDING");
        } else if (rules.target() != null
                && calc.sideIds.stream().anyMatch(id -> calc.total.get(id) >= rules.target())
                && !("ALONE".equals(rules.atTarget()) && tiedAhead(calc, low))) {
            calc.finish("TARGET");
        }
        if (rules.rounds() != null && entries.size() >= rules.rounds()) calc.finish("ROUNDS");
        // Primero quienes siguen; los eliminados después, mejor cuanto más tarde cayeron.
        calc.rankBy(id -> {
            long base = outAt.containsKey(id) ? -1_000_000L + outAt.get(id) : 0L;
            long points = low ? -calc.total.get(id) : calc.total.get(id);
            return base * 1_000_000_000L + points;
        }, false);
    }

    private static boolean tiedAhead(Calc calc, boolean low) {
        long best = calc.sideIds.stream().mapToLong(id -> low ? -calc.total.get(id) : calc.total.get(id)).max().orElse(0);
        return calc.sideIds.stream().filter(id -> (low ? -calc.total.get(id) : calc.total.get(id)) == best).count() > 1;
    }

    /** Los puestos si gana {@code winner} diga lo que diga el marcador: los demás, detrás y en su orden. */
    public static Map<Long, Integer> wonBy(Long winner, State state) {
        Map<Long, Integer> placements = new HashMap<>();
        for (SideState side : state.sides()) {
            long ahead = state.sides().stream().filter(other -> !other.sideId().equals(winner)
                    && other.placement() < side.placement()).count();
            placements.put(side.sideId(), side.sideId().equals(winner) ? 1 : (int) ahead + 2);
        }
        return placements;
    }

    /**
     * Orden de caída: en cada apunte cae quien no suma y los demás suman uno por seguir en pie. Gana el último
     * que queda; quienes caen a la vez comparten puesto.
     */
    private static void elimination(Calc calc, List<EntryInput> entries) {
        Map<Long, Integer> outAt = new HashMap<>();
        int number = 0;
        for (EntryInput entry : entries) {
            number++;
            Map<Long, Long> points = new HashMap<>();
            for (Value value : entry.values()) points.put(value.sideId(), nz(value.points()));
            for (Long id : calc.sideIds) {
                if (outAt.containsKey(id)) continue;
                if (points.getOrDefault(id, 0L) > 0) calc.total.merge(id, 1L, Long::sum);
                else outAt.put(id, number);
            }
        }
        for (Long id : calc.sideIds) {
            calc.current.put(id, calc.total.get(id));
            if (outAt.containsKey(id)) calc.eliminated.put(id, true);
        }
        long alive = calc.sideIds.stream().filter(id -> !outAt.containsKey(id)).count();
        if (calc.sideIds.size() > 1 && alive <= 1 && !entries.isEmpty()) calc.finish("LAST_STANDING");
        calc.rankBy(id -> outAt.containsKey(id) ? (long) outAt.get(id) : Long.MAX_VALUE / 2, false);
    }

    private static void sets(Rules rules, Calc calc, List<EntryInput> entries) {
        long setPoints = rules.setPoints() == null ? 0 : rules.setPoints();
        int set = 1;
        Map<Long, Long> current = new LinkedHashMap<>();
        calc.sideIds.forEach(id -> current.put(id, 0L));
        for (EntryInput entry : entries) {
            calc.entrySets.add(set);
            Long setWinner = null;
            for (Value value : entry.values()) {
                if (!calc.has(value.sideId())) continue;
                current.merge(value.sideId(), nz(value.points()), Long::sum);
                if (value.won()) setWinner = value.sideId();
            }
            if (setWinner == null && setPoints > 0) {
                long best = current.values().stream().mapToLong(Long::longValue).max().orElse(0);
                List<Long> top = calc.sideIds.stream().filter(id -> current.get(id) == best).toList();
                if (best >= setPoints && top.size() == 1) setWinner = top.getFirst();
            }
            if (setWinner != null) {
                calc.add(calc.wins, setWinner, 1);
                calc.sideIds.forEach(id -> current.put(id, 0L));
                set++;
            }
        }
        calc.currentSet = set;
        for (Long id : calc.sideIds) {
            calc.total.put(id, (long) calc.wins.get(id));
            calc.current.put(id, current.get(id));
            if (setPoints > 0) calc.toTarget.put(id, Math.max(0, setPoints - current.get(id)));
        }
        if (rules.target() != null && calc.sideIds.stream().anyMatch(id -> calc.wins.get(id) >= rules.target())) {
            calc.finish("TARGET");
            calc.currentSet = set - 1;
        }
        calc.rankBy(id -> calc.total.get(id) * 1_000_000_000L + calc.current.get(id), false);
    }

    private static void finalScore(Rules rules, Calc calc, List<EntryInput> entries) {
        if (entries.isEmpty()) return;
        EntryInput last = entries.getLast();
        boolean anyPoints = last.values().stream().anyMatch(value -> value.points() != null);
        for (Value value : last.values()) {
            if (!calc.has(value.sideId())) continue;
            calc.total.put(value.sideId(), nz(value.points()));
            calc.current.put(value.sideId(), nz(value.points()));
            if (value.won()) calc.wins.put(value.sideId(), 1);
        }
        if (anyPoints) {
            boolean low = rules.low();
            calc.rankBy(id -> low ? -calc.total.get(id) : calc.total.get(id), false);
        } else {
            calc.rankBy(id -> (long) calc.wins.get(id), false);
        }
        calc.finish("RESULT");
    }

    private static void versus(Rules rules, Calc calc, List<EntryInput> entries) {
        boolean low = rules.low();
        for (EntryInput entry : entries) {
            List<Long> winners = entry.values().stream().filter(v -> v.won() && calc.has(v.sideId()))
                    .map(Value::sideId).toList();
            for (Value value : entry.values()) {
                if (calc.has(value.sideId())) calc.current.merge(value.sideId(), nz(value.points()), Long::sum);
            }
            if (winners.isEmpty()) {
                // Sin ganador marcado: gana quien más (o menos) puntos hizo; si empatan, es empate.
                Map<Long, Long> points = new HashMap<>();
                entry.values().stream().filter(v -> calc.has(v.sideId()) && v.points() != null)
                        .forEach(v -> points.put(v.sideId(), low ? -v.points() : v.points()));
                if (points.size() >= 2) {
                    long best = points.values().stream().mapToLong(Long::longValue).max().orElse(0);
                    List<Long> top = points.entrySet().stream().filter(e -> e.getValue() == best)
                            .map(Map.Entry::getKey).toList();
                    if (top.size() == 1) winners = top;
                }
            }
            for (Long id : winners) calc.add(calc.wins, id, 1);
        }
        for (Long id : calc.sideIds) calc.total.put(id, (long) calc.wins.get(id));
        if (rules.target() != null) {
            for (Long id : calc.sideIds) calc.toTarget.put(id, Math.max(0, rules.target() - calc.total.get(id)));
            if (calc.sideIds.stream().anyMatch(id -> calc.total.get(id) >= rules.target())) calc.finish("TARGET");
        } else if (!entries.isEmpty()) {
            calc.finish("RESULT");
        }
        calc.rankBy(id -> calc.total.get(id) * 1_000_000_000L + (low ? -calc.current.get(id) : calc.current.get(id)),
                false);
    }

    private static void coop(Calc calc, List<EntryInput> entries) {
        if (entries.isEmpty()) return;
        EntryInput last = entries.getLast();
        boolean won = last.values().stream().anyMatch(Value::won);
        calc.coopWon = won;
        for (Value value : last.values()) {
            if (!calc.has(value.sideId())) continue;
            calc.total.put(value.sideId(), nz(value.points()));
            calc.current.put(value.sideId(), nz(value.points()));
            if (won) calc.wins.put(value.sideId(), 1);
        }
        for (Long id : calc.sideIds) calc.placement.put(id, won ? 1 : 2);
        calc.finish("RESULT");
    }

    // ---- Puntos de liga ----

    /**
     * Puntos de liga de cada lado. La tabla de puestos es lo normal; «SIZE» da un punto por cada lado superado
     * (ganar a cinco vale más que ganar a dos), «GAME» los puntos de la propia partida (si gana quien más) y «MANUAL» lo que reparta
     * quien organiza. Encima van el peso del juego y, si la liga lo quiere, un punto solo por jugar. En solitario,
     * sin rival (y fuera de los cooperativos), no se suma nada. Si solo se apunta quién ganó ({@code onlyWinner}), los
     * demás comparten el segundo puesto porque no se sabe más: nadie ha quedado segundo y no suman por ello.
     */
    private static Map<Long, Integer> leaguePoints(String sheet, Rules rules, Calc calc, boolean draw,
                                                   boolean onlyWinner, Map<Long, Integer> manualPoints) {
        List<Integer> table = rules.leaguePoints() == null || rules.leaguePoints().isEmpty()
                ? DEFAULT_LEAGUE_POINTS : rules.leaguePoints();
        int drawPoints = rules.drawPoints() == null ? DEFAULT_DRAW_POINTS : rules.drawPoints();
        String system = rules.system();
        int bonus = rules.attendance() ? 1 : 0;
        int weight = rules.weightOrOne();
        Map<Long, Integer> points = new LinkedHashMap<>();
        int sides = calc.sideIds.size();
        for (Long id : calc.sideIds) {
            if (sides == 1 && !COOP.equals(sheet)) {
                points.put(id, 0);
                continue;
            }
            int placement = calc.placement.getOrDefault(id, 1);
            int value;
            if ("MANUAL".equals(system)) {
                points.put(id, Math.max(0, Math.min(MAX_MANUAL_POINTS, manualPoints.getOrDefault(id, 0))));
                continue;
            }
            if (COOP.equals(sheet)) {
                value = !calc.coopWon ? 0 : "TABLE".equals(system) ? table.getFirst() : 1;
            } else if ("GAME".equals(system) && gamePointsRankWell(sheet, rules)) {
                // Con fichas, lo que uno gana lo pierde otro: perder resta.
                int floor = "CHIPS".equals(rules.mode()) ? -MAX_GAME_POINTS : 0;
                value = (int) Math.max(floor, Math.min(MAX_GAME_POINTS, nz(calc.total.get(id))));
            } else if ("SIZE".equals(system)) {
                value = (int) calc.sideIds.stream()
                        .filter(other -> calc.placement.getOrDefault(other, 1) > placement).count();
            } else if (draw) {
                value = drawPoints;
            } else if (sides == 2 || onlyWinner) {
                value = placement == 1 ? table.getFirst() : 0;
            } else {
                value = placement - 1 < table.size() ? table.get(placement - 1) : 0;
            }
            points.put(id, value * weight + bonus);
        }
        return points;
    }

    private static long nz(Long value) {
        return value == null ? 0 : value;
    }

    /** Estado intermedio del cálculo. */
    private static final class Calc {
        final List<Long> sideIds;
        final Map<Long, Long> total = new LinkedHashMap<>();
        final Map<Long, Long> current = new LinkedHashMap<>();
        final Map<Long, Integer> wins = new LinkedHashMap<>();
        final Map<Long, Boolean> eliminated = new HashMap<>();
        final Map<Long, Long> toTarget = new HashMap<>();
        final Map<Long, Integer> placement = new HashMap<>();
        final Map<Long, Map<String, Long>> extras = new HashMap<>();
        final List<Integer> entrySets = new ArrayList<>();
        boolean finished;
        boolean coopWon;
        String reason;
        Integer currentSet;

        Calc(List<Long> sideIds) {
            this.sideIds = List.copyOf(sideIds);
            for (Long id : sideIds) {
                total.put(id, 0L);
                current.put(id, 0L);
                wins.put(id, 0);
                extras.put(id, new LinkedHashMap<>());
            }
        }

        boolean has(Long sideId) {
            return sideId != null && total.containsKey(sideId);
        }

        void add(Map<Long, Integer> map, Long id, int amount) {
            map.merge(id, amount, Integer::sum);
        }

        void sumExtras(EntryInput entry) {
            for (Value value : entry.values()) {
                if (!has(value.sideId()) || value.extras() == null) continue;
                value.extras().forEach((key, amount) -> {
                    if (key != null && amount != null) extras.get(value.sideId()).merge(key, amount, Long::sum);
                });
            }
        }

        void finish(String why) {
            if (!finished) {
                finished = true;
                reason = why;
            }
        }

        /** Puestos con empates compartidos (1, 1, 3): mayor clave, mejor puesto. */
        void rankBy(java.util.function.Function<Long, Long> key, boolean ascending) {
            List<Long> ordered = new ArrayList<>(sideIds);
            Comparator<Long> comparator = Comparator.comparing(key);
            ordered.sort(ascending ? comparator : comparator.reversed());
            for (int i = 0; i < ordered.size(); i++) {
                Long id = ordered.get(i);
                if (i > 0 && Objects.equals(key.apply(id), key.apply(ordered.get(i - 1)))) {
                    placement.put(id, placement.get(ordered.get(i - 1)));
                } else {
                    placement.put(id, i + 1);
                }
            }
        }
    }
}
