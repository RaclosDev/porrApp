package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO.Template;
import app.porrapp.model.BoardNightPlayer;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class BoardCatalogAndPairingTest {

    private final BoardCatalog catalog = new BoardCatalog();

    @Test
    void catalogHasManyValidGamesWithUniqueKeys() {
        List<Template> all = catalog.all();

        assertThat(all).hasSizeGreaterThan(140);
        assertThat(all.stream().map(Template::key).distinct().count()).isEqualTo(all.size());
        assertThat(all).allSatisfy(template -> {
            assertThat(BoardRules.SHEETS).contains(template.sheet());
            BoardLeagueService.validRules(template.rules());
        });
    }

    @Test
    void searchFindsGamesByNameOrAliasWithoutAccents() {
        assertThat(catalog.search("catan", 5)).first().extracting(Template::key).isEqualTo("catan");
        assertThat(catalog.search("No Thanks", 5)).first().extracting(Template::name).isEqualTo("¡No, gracias!");
        assertThat(catalog.search("6 nimmt", 5)).first().extracting(Template::name).isEqualTo("Toma 6");
        assertThat(catalog.search("chinchon", 5)).first().extracting(Template::name).isEqualTo("Chinchón");
        assertThat(catalog.search("warhammer", 10)).extracting(Template::name).contains("Warhammer 40.000");
        assertThat(catalog.search("culo", 5)).first().extracting(Template::key).isEqualTo("culo");
        assertThat(catalog.search("truco", 5)).first().extracting(Template::key).isEqualTo("truco-argentino");
        assertThat(catalog.search("legion", 5)).first().extracting(Template::key).isEqualTo("star-wars-legion");
        assertThat(catalog.search("zzzz", 5)).isEmpty();
    }

    @Test
    void roundRobinPairsEveryoneOnceAcrossTheRounds() {
        List<Long> players = List.of(1L, 2L, 3L, 4L, 5L);
        Set<String> seen = new HashSet<>();
        int rounds = BoardTournamentService.roundRobinRounds(players.size());
        for (int round = 1; round <= rounds; round++) {
            for (long[] pair : BoardTournamentService.roundRobin(players, round)) {
                assertThat(seen.add(Math.min(pair[0], pair[1]) + "-" + Math.max(pair[0], pair[1]))).isTrue();
            }
        }
        assertThat(seen).hasSize(10);
        assertThat(BoardTournamentService.roundRobin(players, rounds + 1)).isEmpty();
    }

    @Test
    void swissAvoidsRepeatsAndGivesOneByeWithOddPlayers() {
        List<Long> players = List.of(1L, 2L, 3L, 4L, 5L, 6L, 7L);
        List<long[]> first = BoardTournamentService.swiss(players, List.of(), 1);

        assertThat(first).hasSize(3);
        assertThat(BoardTournamentService.swissRounds(players.size())).isEqualTo(3);
        assertThat(BoardTournamentService.swiss(players, List.of(), 4)).isEmpty();
    }

    /** La plaza de cualquiera pasa a otro en cualquier ronda: los cruces que faltan siguen siendo los que tocan. */
    @Test
    void aSeatHandedOverMidLeagueNeitherRepeatsNorSkipsAPairing() {
        for (int size = 3; size <= 8; size++) {
            int rounds = BoardTournamentService.roundRobinRounds(size);
            for (long leaving = 1; leaving <= size; leaving++) {
                for (int after = 1; after < rounds; after++) {
                    long gone = leaving;
                    List<Long> players = new ArrayList<>(java.util.stream.LongStream.rangeClosed(1, size).boxed().toList());
                    List<BoardTournamentService.Pairing> played = new ArrayList<>();
                    for (int round = 1; round <= rounds; round++) {
                        for (long[] pair : BoardTournamentService.roundRobin(
                                BoardTournamentService.leagueOrder(players, played), round)) {
                            played.add(new BoardTournamentService.Pairing(round, pair[0], pair[1], true, false, 0, 1, 0));
                        }
                        if (round != after) continue;
                        players.replaceAll(id -> id == gone ? 99 : id);
                        java.util.Collections.sort(players);
                        played.replaceAll(one -> new BoardTournamentService.Pairing(one.round(), one.a() == gone ? 99 : one.a(),
                                one.b() == gone ? 99 : one.b(), true, false, 0, 1, 0));
                    }
                    assertThat(played.stream().map(one -> Set.of(one.a(), one.b())).distinct())
                            .hasSize(size * (size - 1) / 2).hasSameSizeAs(played);
                }
            }
        }
    }

    @Test
    void swissStepsBackInsteadOfRepeatingAPairing() {
        // Con todos a los mismos puntos, 1-2 y 3-4 dejarían a 5 y 6, que ya han jugado.
        List<Long> six = List.of(1L, 2L, 3L, 4L, 5L, 6L);
        List<BoardTournamentService.Pairing> previous = List.of(draw(1, 1, 3), draw(1, 2, 4), draw(1, 5, 6));
        List<long[]> second = BoardTournamentService.swiss(six, previous, 2);
        assertThat(second).hasSize(3).noneMatch(pair -> played(previous, pair));
        assertThat(second.getFirst()).containsExactly(1L, 2L);
    }

    @Test
    void swissNeverRepeatsWithAnyNumberOfPlayers() {
        java.util.Random random = new java.util.Random(7);
        for (int size = BoardTournamentService.MIN_PLAYERS; size <= BoardTournamentService.MAX_PLAYERS; size++) {
            List<Long> players = java.util.stream.LongStream.rangeClosed(1, size).boxed().toList();
            for (int attempt = 0; attempt < 20; attempt++) {
                List<BoardTournamentService.Pairing> previous = new java.util.ArrayList<>();
                for (int round = 1; round <= BoardTournamentService.swissRounds(size); round++) {
                    List<long[]> pairs = BoardTournamentService.swiss(players, previous, round);
                    assertThat(pairs).hasSize(size / 2).noneMatch(pair -> played(previous, pair));
                    for (long[] pair : pairs) {
                        previous.add(new BoardTournamentService.Pairing(round, pair[0], pair[1], true, false,
                                random.nextInt(2), 1, 0));
                    }
                }
            }
        }
    }

    /** Torneos enteros al azar de 3 a 12: sin cruces repetidos ni quien descanse dos veces, con empates y sin ellos. */
    @Test
    void wholeTournamentsNeitherRepeatAPairingNorRestAnyoneTwice() {
        java.util.Random random = new java.util.Random(24);
        for (int size = 3; size <= 12; size++) {
            List<Long> players = java.util.stream.LongStream.rangeClosed(1, size).boxed().toList();
            for (int attempt = 0; attempt < 60; attempt++) {
                for (String format : List.of("SWISS", "LEAGUE", "KNOCKOUT")) {
                    List<BoardTournamentService.Pairing> previous = new java.util.ArrayList<>();
                    java.util.Map<Long, Integer> rests = new java.util.HashMap<>();
                    Set<Long> alive = new java.util.HashSet<>(players);
                    int round = 0;
                    while (true) {
                        List<long[]> pairs = switch (format) {
                            case "SWISS" -> BoardTournamentService.swiss(players, previous, round + 1);
                            case "LEAGUE" -> BoardTournamentService.roundRobin(
                                    BoardTournamentService.leagueOrder(players, previous), round + 1);
                            default -> BoardTournamentService.knockout(players, previous, round + 1);
                        };
                        if (pairs.isEmpty()) break;
                        round++;
                        String when = format + " de " + size + ", ronda " + round;
                        assertThat(pairs).as(when).hasSize(alive.size() / 2).noneMatch(pair -> played(previous, pair));
                        Set<Long> resting = new java.util.HashSet<>(alive);
                        for (long[] pair : pairs) {
                            assertThat(resting.remove(pair[0]) && resting.remove(pair[1])).as(when).isTrue();
                            boolean draw = !"KNOCKOUT".equals(format) && random.nextInt(4) == 0;
                            int seat = random.nextInt(2);
                            previous.add(new BoardTournamentService.Pairing(round, pair[0], pair[1], true, draw,
                                    draw ? null : seat, 0, 0));
                            if ("KNOCKOUT".equals(format)) alive.remove(pair[1 - seat]);
                        }
                        resting.forEach(id -> rests.merge(id, 1, Integer::sum));
                        assertThat(rests.values()).as(when).allMatch(times -> times == 1);
                    }
                    if ("LEAGUE".equals(format)) assertThat(previous).hasSize(size * (size - 1) / 2);
                    if ("KNOCKOUT".equals(format)) assertThat(alive).hasSize(1);
                    if ("SWISS".equals(format)) assertThat(round).isEqualTo(BoardTournamentService.swissRounds(size));
                }
            }
        }
    }

    private static BoardTournamentService.Pairing draw(int round, long a, long b) {
        return new BoardTournamentService.Pairing(round, a, b, true, true, null, 1, 1);
    }

    private static boolean played(List<BoardTournamentService.Pairing> previous, long[] pair) {
        return previous.stream().anyMatch(old -> Set.of(old.a(), old.b()).equals(Set.of(pair[0], pair[1])));
    }

    @Test
    void knockoutNeverRestsTheSamePlayerTwice() {
        List<Long> players = List.of(1L, 2L, 3L, 4L, 5L);
        // El 5 descansó en la primera ronda; el 1 y el 3 ganaron.
        List<BoardTournamentService.Pairing> firstRound = List.of(
                new BoardTournamentService.Pairing(1, 1, 2, true, false, 0, 3, 1),
                new BoardTournamentService.Pairing(1, 3, 4, true, false, 0, 2, 0));

        List<long[]> second = BoardTournamentService.knockout(players, firstRound, 2);

        assertThat(second).hasSize(1);
        assertThat(Set.of(second.getFirst()[0], second.getFirst()[1])).containsExactlyInAnyOrder(1L, 5L);
    }

    @Test
    void aTournamentStartedBeforeMarkingItsPlayersKeepsWhoSaidYes() {
        List<BoardNightPlayer> before = List.of(new BoardNightPlayer(1L, 7L, "YES"), new BoardNightPlayer(1L, 3L, "YES"),
                new BoardNightPlayer(1L, 5L, "NO"));
        assertThat(BoardTournamentService.participants(before)).containsExactly(3L, 7L);

        List<BoardNightPlayer> marked = List.of(new BoardNightPlayer(1L, 7L, "YES"),
                new BoardNightPlayer(1L, 3L, "NO", true), new BoardNightPlayer(1L, 5L, "YES", true));
        assertThat(BoardTournamentService.participants(marked)).containsExactly(3L, 5L);
    }

    @Test
    void knockoutKeepsOnlyWinners() {
        List<Long> players = List.of(1L, 2L, 3L, 4L);
        List<BoardTournamentService.Pairing> firstRound = List.of(
                new BoardTournamentService.Pairing(1, 1, 2, true, false, 0, 3, 1),
                new BoardTournamentService.Pairing(1, 3, 4, true, false, 1, 0, 2));
        List<long[]> second = BoardTournamentService.knockout(players, firstRound, 2);

        assertThat(second).hasSize(1);
        assertThat(Set.of(second.getFirst()[0], second.getFirst()[1])).containsExactlyInAnyOrder(1L, 4L);
    }
}
