package app.porrapp.service.league;

import app.porrapp.dto.PokerDTO.*;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.PokerSession;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/** Torneos al azar (semilla fija): las cuentas cuadran al céntimo pase lo que pase en la mesa. */
class PokerTournamentRandomTest {
    private static final long NOW = java.time.Instant.parse("2027-02-01T20:00:00Z").toEpochMilli();
    private static final int TOURNAMENTS = 1500;

    @Test
    void whatGoesInIsAlwaysPrizesPlusLeftoverAndReopeningChangesNothing() {
        var random = new Random(20261224);
        int closedCount = 0;
        for (int i = 0; i < TOURNAMENTS; i++) {
            var session = randomSession(random);
            PokerTournament.apply(session, command(Action.START, null), NOW);
            for (int step = random.nextInt(60); step > 0; step--) {
                playOne(session, random);
                checkTable(session, "torneo " + i);
            }
            Command close = closing(session, random);
            var before = snapshot(session);
            try {
                PokerTournament.apply(session, close, NOW + 1);
            } catch (BusinessException rejected) {
                // Solo se rechaza si el reparto ya no cabe en la mesa que ha quedado; entonces no toca nada.
                assertThat(session.getClosedAt()).isNull();
                assertThat(snapshot(session)).isEqualTo(before);
                continue;
            }
            closedCount++;
            var closed = PokerTournament.view(session, NOW + 1);
            checkMoney(session, closed, "torneo " + i);

            // Guardar «Editar torneo» sin tocar nada deja lo mismo.
            PokerTournament.editResults(session, new EditResults(session.getScheduledOn(), 0L, closed.results().stream()
                    .map(row -> new ResultEdit(row.playerId(), row.rebuys(), row.addOns(), row.prizeCents(), row.points(),
                            row.place())).toList()));
            assertThat(PokerTournament.view(session, NOW + 1).results()).as("editar " + i).isEqualTo(closed.results());

            PokerTournament.reopen(session);
            checkTable(session, "reabierto " + i);
            PokerTournament.apply(session, close, NOW + 2);
            var again = PokerTournament.view(session, NOW + 2);
            assertThat(again.results()).as("reabrir " + i).isEqualTo(closed.results());
            assertThat(again.leftoverCents()).isEqualTo(closed.leftoverCents());
        }
        assertThat(closedCount).isGreaterThan(TOURNAMENTS * 9 / 10);
    }

    @Test
    void everyMarkCanBeUndoneRightAwayLeavingTheTableAsItWas() {
        var random = new Random(7);
        for (int i = 0; i < TOURNAMENTS; i++) {
            var session = randomSession(random);
            PokerTournament.apply(session, command(Action.START, null), NOW);
            for (int step = 0; step < 25; step++) playOne(session, random);
            for (var mark : List.of(Action.REBUY, Action.ADD_ON, Action.ELIMINATE)) {
                for (Entry entry : session.getEntries()) {
                    var before = snapshot(session);
                    if (!tryApply(session, command(mark, entry.playerId()))) continue;
                    PokerTournament.apply(session, command(Action.valueOf("UNDO_"
                            + (mark == Action.ELIMINATE ? "ELIMINATION" : mark.name())), entry.playerId()), NOW);
                    assertThat(snapshot(session)).as(mark + " " + i).isEqualTo(before);
                }
            }
        }
    }

    private static void checkTable(PokerSession session, String which) {
        var ids = session.getEntries().stream().map(Entry::playerId).toList();
        assertThat(session.getEliminations()).as(which).doesNotHaveDuplicates().isSubsetOf(ids)
                .hasSizeLessThan(ids.size());
        assertThat(session.getEntries()).as(which).allMatch(entry -> entry.rebuys() >= 0 && entry.addOns() >= 0);
        var view = PokerTournament.view(session, NOW);
        assertThat(view.potCents()).as(which).isEqualTo(session.getEntries().stream()
                .mapToLong(entry -> paid(entry, session.getSettings())).sum());
        assertThat(view.prizes().stream().mapToLong(Long::longValue).sum()).as(which).isLessThanOrEqualTo(view.potCents());
        assertThat(view.prizes()).as(which).allMatch(prize -> prize >= 0);
    }

    private static void checkMoney(PokerSession session, Session closed, String which) {
        var results = closed.results();
        assertThat(results.stream().mapToLong(Result::paidCents).sum()).as(which).isEqualTo(closed.potCents());
        assertThat(results.stream().mapToLong(Result::prizeCents).sum() + closed.leftoverCents()).as(which)
                .isEqualTo(closed.potCents());
        assertThat(closed.leftoverCents()).as(which).isNotNegative();
        assertThat(results).as(which).hasSameSizeAs(session.getEntries());
        // Los puestos saltan los que ocupan los empatados: 1, 1, 3…
        for (int i = 0; i < results.size(); i++) {
            int place = results.get(i).place();
            assertThat(place).as(which).isEqualTo(1 + (int) results.stream().filter(row -> row.place() < place).count());
        }
        // Los puntos por puesto también se reparten enteros, salvo que haya más puestos con puntos que jugadores.
        long points = results.stream().mapToLong(row -> row.points().movePointRight(2).longValueExact()).sum();
        long playing = session.getSettings().pointsFollowEntries() ? 100L * results.size() : 0;
        long byPlace = PokerTournament.points(session.getSettings(), session.getEntries(), closed.closedAt()).stream()
                .limit(results.size()).mapToLong(Long::longValue).sum();
        assertThat(points).as(which).isEqualTo(playing + byPlace);
    }

    private static List<Object> snapshot(PokerSession session) {
        return List.of(session.getEntries(), session.getEliminations(), session.getSettings(), session.getComebacks());
    }

    private static long paid(Entry entry, Settings settings) {
        return settings.buyInCents()
                + (settings.rebuy() == null ? 0L : (long) entry.rebuys() * settings.rebuy().costCents())
                + (settings.addOn() == null ? 0L : (long) entry.addOns() * settings.addOn().costCents());
    }

    private static boolean tryApply(PokerSession session, Command command) {
        try {
            PokerTournament.apply(session, command, NOW);
            return true;
        } catch (BusinessException notNow) {
            return false;
        }
    }

    private static void playOne(PokerSession session, Random random) {
        long player = 1 + random.nextInt(session.getEntries().size());
        switch (random.nextInt(12)) {
            case 0, 1, 2 -> tryApply(session, command(Action.REBUY, player));
            case 3, 4 -> tryApply(session, command(Action.ADD_ON, player));
            case 5, 6 -> tryApply(session, command(Action.ELIMINATE, player));
            case 7 -> tryApply(session, command(Action.UNDO_REBUY, player));
            case 8 -> tryApply(session, command(Action.UNDO_ADD_ON, player));
            case 9 -> tryApply(session, command(Action.UNDO_ELIMINATION, random.nextBoolean() ? player : null));
            case 10 -> tryApply(session, Command.setExtras(0L, player, random.nextInt(4), random.nextInt(2)));
            default -> {
                int places = 1 + random.nextInt(session.getEntries().size());
                long pot = PokerTournament.view(session, NOW).potCents();
                tryApply(session, random.nextBoolean()
                        ? new Command(Action.SET_PRIZES, 0L, null, null, shares(places, random))
                        : new Command(Action.SET_PRIZES, 0L, null, null, null, amounts(places, pot, random)));
            }
        }
    }

    /** Gana el que queda, pactan sin contar las fichas o se cuentan. */
    private static Command closing(PokerSession session, Random random) {
        var active = session.getEntries().stream().map(Entry::playerId)
                .filter(id -> !session.getEliminations().contains(id)).toList();
        if (active.size() > 1 && random.nextInt(3) == 0) {
            var order = new ArrayList<>(active);
            Collections.shuffle(order, random);
            PokerTournament.apply(session, Command.setEliminations(0L,
                    concat(session.getEliminations(), order.subList(1, order.size()))), NOW);
            return command(Action.CLOSE, null);
        }
        if (active.size() == 1) return command(Action.CLOSE, null);
        Settings settings = session.getSettings();
        long chips = session.getEntries().stream().mapToLong(entry -> settings.startingChips()
                + (settings.rebuy() == null ? 0L : (long) entry.rebuys() * settings.rebuy().chips())
                + (settings.addOn() == null ? 0L : (long) entry.addOns() * settings.addOn().chips())).sum();
        // Con pocas porciones salen empates a menudo.
        int slices = random.nextBoolean() ? active.size() : 1 + random.nextInt(50);
        var stacks = new HashMap<Long, Long>();
        long left = chips;
        for (int i = 0; i < slices; i++) {
            stacks.merge(active.get(random.nextBoolean() ? i % active.size() : random.nextInt(active.size())),
                    chips / slices, Long::sum);
            left -= chips / slices;
        }
        stacks.merge(active.getFirst(), left, Long::sum);
        return new Command(Action.CLOSE, 0L, null, active.stream()
                .map(id -> new FinalStack(id, stacks.getOrDefault(id, 0L))).toList());
    }

    private static <T> List<T> concat(List<T> one, List<T> two) {
        var all = new ArrayList<>(one);
        all.addAll(two);
        assertThat(new HashSet<>(all)).hasSameSizeAs(all);
        return all;
    }

    private static PokerSession randomSession(Random random) {
        int players = 2 + random.nextInt(13);
        // Precios con céntimos sueltos y también gratis.
        int[] prices = {0, 1, 333, 500, 999, 1000, 1250, 2000, 1_000_000};
        var levels = List.of(new BlindLevel(15, 25, 50, 0), new BlindLevel(10, 0, 0, 0), new BlindLevel(15, 50, 100, 10));
        Extra rebuy = random.nextInt(4) == 0 ? null : new Extra(prices[random.nextInt(prices.length)], 5000,
                random.nextBoolean() ? null : 1 + random.nextInt(3), 1 + random.nextInt(3));
        Extra addOn = random.nextBoolean() ? null : new Extra(prices[random.nextInt(prices.length)], 7000, 1, 3);
        int places = 1 + random.nextInt(players);
        int mode = random.nextInt(3);
        var session = new PokerSession();
        session.setId(1L);
        session.setScheduledOn(LocalDate.of(2027, 2, 1));
        session.setSettings(new Settings(prices[random.nextInt(prices.length)], 10000, rebuy, addOn, shares(places, random),
                levels, null, null, new int[]{1, 50, 100, 500, 1000}[random.nextInt(5)],
                random.nextBoolean() ? null : IntStream.range(0, places).map(i -> places - i).boxed().toList(),
                mode == 0 ? null : true));
        session.setEntries(IntStream.rangeClosed(1, players).mapToObj(id -> new Entry(id, "J" + id, 0, 0)).toList());
        return session;
    }

    private static List<Integer> shares(int places, Random random) {
        var shares = new ArrayList<>(Collections.nCopies(places, 1));
        for (int spare = 100 - places; spare > 0; spare--) {
            int place = Math.min(random.nextInt(places), random.nextInt(places));
            shares.set(place, shares.get(place) + 1);
        }
        return shares;
    }

    private static List<Long> amounts(int places, long pot, Random random) {
        long most = Math.max(1, pot / places);
        return IntStream.range(0, places).mapToObj(i -> 1 + (long) (random.nextDouble() * most)).toList();
    }

    private static Command command(Action action, Long player) {
        return new Command(action, 0L, player);
    }
}
