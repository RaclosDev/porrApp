package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO.Template;
import app.porrapp.model.BoardNightPlayer;
import org.junit.jupiter.api.Test;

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
