package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO.Rules;
import app.porrapp.dto.BoardDTO.SideState;
import app.porrapp.dto.BoardDTO.Value;
import app.porrapp.service.board.BoardRules.EntryInput;
import app.porrapp.service.board.BoardRules.Outcome;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class BoardRulesTest {

    private static final List<Long> FOUR = List.of(1L, 2L, 3L, 4L);
    private static final List<Long> TWO = List.of(1L, 2L);

    private static Rules rules(String direction, Long target, String atTarget, Integer rounds, Long setPoints) {
        return new Rules(direction, null, target, atTarget, rounds, setPoints, null, null, null, null, null, null,
                null, null);
    }

    /** Un apunte con los puntos de cada lado, en orden. */
    private static EntryInput points(long... values) {
        List<Value> list = new ArrayList<>();
        for (int i = 0; i < values.length; i++) list.add(new Value((long) i + 1, values[i], false, null));
        return new EntryInput(list);
    }

    private static EntryInput won(long sideId, int sides) {
        List<Value> list = new ArrayList<>();
        for (long id = 1; id <= sides; id++) list.add(new Value(id, null, id == sideId, null));
        return new EntryInput(list);
    }

    private static List<Integer> placements(Outcome outcome) {
        return outcome.state().sides().stream().map(SideState::placement).toList();
    }

    @Test
    void playingAloneGivesNoLeaguePoints() {
        for (String system : new String[]{null, "GAME", "SIZE", "MANUAL"}) {
            Rules solo = new Rules(null, null, null, null, null, null, null, null, null, system, true, null, null, null);
            Outcome outcome = BoardRules.evaluate(BoardRules.FINAL, solo, List.of(1L), List.of(points(40)), Map.of(),
                    Map.of(1L, 5));
            assertThat(outcome.leaguePoints()).containsEntry(1L, 0);
            assertThat(placements(outcome)).containsExactly(1);
        }
    }

    @Test
    void aTieAtTheTopPlaysAnotherRoundOnlyIfTheGameSaysSo() {
        List<EntryInput> tied = List.of(points(200, 200, 50));
        List<Long> three = List.of(1L, 2L, 3L);
        assertThat(BoardRules.evaluate(BoardRules.ROUND_POINTS, rules(null, 200L, "WIN", null, null), three, tied)
                .state().finished()).isTrue();
        Rules alone = rules(null, 200L, "ALONE", null, null);
        assertThat(BoardRules.evaluate(BoardRules.ROUND_POINTS, alone, three, tied).state().finished()).isFalse();
        Outcome decided = BoardRules.evaluate(BoardRules.ROUND_POINTS, alone, three,
                List.of(points(200, 200, 50), points(10, 30, 0)));
        assertThat(decided.state().finished()).isTrue();
        assertThat(placements(decided)).containsExactly(2, 1, 3);
    }

    @Test
    void whoBuysBackInKeepsPlaying() {
        Rules chinchon = rules("LOW", 100L, "OUT", null, null);
        List<EntryInput> rounds = new ArrayList<>(List.of(points(110, 40, 20)));
        List<Long> three = List.of(1L, 2L, 3L);
        assertThat(BoardRules.evaluate(BoardRules.ROUND_POINTS, chinchon, three, rounds).side(1L).eliminated()).isTrue();
        rounds.add(points(-70, 5, 10));
        Outcome back = BoardRules.evaluate(BoardRules.ROUND_POINTS, chinchon, three, rounds);
        assertThat(back.side(1L).eliminated()).isFalse();
        assertThat(back.side(1L).total()).isEqualTo(40);
    }

    @Test
    void theWinnerSaidByHandGoesFirstAndTheRestKeepTheirOrder() {
        Rules table = rules(null, null, null, null, null);
        Outcome scored = BoardRules.evaluate(BoardRules.FINAL, table, FOUR, List.of(points(30, 30, 10, 20)));
        Map<Long, Integer> untied = BoardRules.wonBy(2L, scored.state());
        assertThat(untied).isEqualTo(Map.of(1L, 2, 2L, 1, 3L, 4, 4L, 3));
        // Sin nada apuntado solo se sabe quién gana: nadie ha quedado segundo.
        Map<Long, Integer> only = BoardRules.wonBy(3L,
                BoardRules.evaluate(BoardRules.FINAL, table, FOUR, List.of()).state());
        assertThat(BoardRules.evaluate(BoardRules.FINAL, table, FOUR, List.of(), only).leaguePoints())
                .isEqualTo(Map.of(1L, 0, 2L, 0, 3L, 3, 4L, 0));
    }

    @Test
    void aSingleVersusKeepsTheScoreThatWasWritten() {
        Outcome won = BoardRules.evaluate(BoardRules.VERSUS, Rules.empty(), TWO, List.of(points(3, 1)));
        assertThat(won.side(1L).total()).isEqualTo(3);
        assertThat(won.side(2L).total()).isEqualTo(1);
        assertThat(placements(won)).containsExactly(1, 2);
        assertThat(won.leaguePoints()).containsEntry(1L, 3).containsEntry(2L, 0);

        Outcome draw = BoardRules.evaluate(BoardRules.VERSUS, Rules.empty(), TWO, List.of(points(2, 2)));
        assertThat(draw.side(1L).total()).isEqualTo(2);
        assertThat(placements(draw)).containsExactly(1, 1);
        assertThat(BoardRules.evaluate(BoardRules.VERSUS, Rules.empty(), TWO, List.of(won(1L, 2))).side(1L).total())
                .isEqualTo(1);
    }

    @Test
    void chinchonEliminatesWhoeverPassesTheTargetAndTheLastOneStandingWins() {
        Rules chinchon = rules("LOW", 100L, "OUT", null, null);
        Outcome outcome = BoardRules.evaluate(BoardRules.ROUND_POINTS, chinchon, List.of(1L, 2L, 3L), List.of(
                points(40, 20, 10), points(70, 30, -10), points(5, 30, 40)));

        assertThat(outcome.side(1L).eliminated()).isTrue();
        assertThat(outcome.side(1L).total()).isEqualTo(115);
        assertThat(outcome.state().finished()).isFalse();
        assertThat(placements(outcome)).containsExactly(3, 2, 1);
        assertThat(outcome.side(2L).toTarget()).isEqualTo(20);

        Outcome over = BoardRules.evaluate(BoardRules.ROUND_POINTS, chinchon, List.of(1L, 2L, 3L), List.of(
                points(40, 20, 10), points(70, 30, -10), points(5, 30, 40), points(0, 30, 10)));
        assertThat(over.state().finished()).isTrue();
        assertThat(over.state().reason()).isEqualTo("LAST_STANDING");
        assertThat(over.state().leaderSideIds()).containsExactly(3L);
        // El que cayó después queda por delante del que cayó antes.
        assertThat(placements(over)).containsExactly(3, 2, 1);
        assertThat(over.leaguePoints()).containsEntry(3L, 3).containsEntry(2L, 1).containsEntry(1L, 0);
    }

    @Test
    void noThanksIsLowestTotalAfterFixedRounds() {
        Rules noThanks = rules("LOW", null, null, 2, null);
        Outcome outcome = BoardRules.evaluate(BoardRules.ROUND_POINTS, noThanks, FOUR,
                List.of(points(30, 12, 45, 12), points(10, 20, 5, 20)));

        assertThat(outcome.state().finished()).isTrue();
        assertThat(outcome.state().reason()).isEqualTo("ROUNDS");
        assertThat(outcome.side(2L).total()).isEqualTo(32);
        // Empatados a 32 comparten el primer puesto; el siguiente es el 3.º.
        assertThat(placements(outcome)).containsExactly(3, 1, 4, 1);
        assertThat(outcome.leaguePoints()).containsEntry(2L, 3).containsEntry(4L, 3).containsEntry(1L, 0);
    }

    @Test
    void highestWinsWhenSomeoneReachesTheTarget() {
        Outcome outcome = BoardRules.evaluate(BoardRules.ROUND_POINTS, rules(null, 500L, "WIN", null, null), TWO,
                List.of(points(300, 120), points(220, 50)));

        assertThat(outcome.state().finished()).isTrue();
        assertThat(outcome.state().reason()).isEqualTo("TARGET");
        assertThat(outcome.state().leaderSideIds()).containsExactly(1L);
        assertThat(outcome.leaguePoints()).containsEntry(1L, 3).containsEntry(2L, 0);
    }

    @Test
    void musClosesAGameAtFortyStonesAndTheCowAtThreeGames() {
        Rules mus = rules(null, 3L, null, null, 40L);
        List<EntryInput> hands = new ArrayList<>();
        hands.add(points(25, 10));
        hands.add(points(16, 5));   // 41-15: juego para la pareja 1
        hands.add(won(2, 2));       // órdago: juego para la pareja 2
        hands.add(points(10, 0));
        Outcome partial = BoardRules.evaluate(BoardRules.SETS, mus, TWO, hands);

        assertThat(partial.entrySets()).containsExactly(1, 1, 2, 3);
        assertThat(partial.side(1L).total()).isEqualTo(1);
        assertThat(partial.side(2L).total()).isEqualTo(1);
        assertThat(partial.side(1L).current()).isEqualTo(10);
        assertThat(partial.side(1L).toTarget()).isEqualTo(30);
        assertThat(partial.state().currentSet()).isEqualTo(3);
        assertThat(partial.state().finished()).isFalse();

        hands.add(points(30, 0));   // 40: segundo juego para la pareja 1
        hands.add(points(40, 0));   // tercero: vaca
        Outcome done = BoardRules.evaluate(BoardRules.SETS, mus, TWO, hands);
        assertThat(done.state().finished()).isTrue();
        assertThat(done.side(1L).wins()).isEqualTo(3);
        assertThat(placements(done)).containsExactly(1, 2);
    }

    @Test
    void roundWinsEndsWhenSomeoneReachesTheTarget() {
        Rules tute = rules(null, 2L, null, null, null);
        Outcome outcome = BoardRules.evaluate(BoardRules.ROUND_WINS, tute, List.of(1L, 2L, 3L),
                List.of(won(1, 3), won(3, 3), won(1, 3)));

        assertThat(outcome.state().finished()).isTrue();
        assertThat(outcome.side(1L).total()).isEqualTo(2);
        assertThat(placements(outcome)).containsExactly(1, 3, 2);
    }

    @Test
    void winnerSheetIsOneTapAndTheRestShareSecondPlace() {
        Outcome outcome = BoardRules.evaluate(BoardRules.WINNER, Rules.empty(), FOUR, List.of(won(3, 4)));

        assertThat(outcome.state().finished()).isTrue();
        assertThat(placements(outcome)).containsExactly(2, 2, 1, 2);
        assertThat(outcome.leaguePoints()).isEqualTo(Map.of(1L, 0, 2L, 0, 3L, 3, 4L, 0));
        assertThat(BoardRules.singleShot(BoardRules.WINNER, Rules.empty())).isTrue();
    }

    @Test
    void winnerSheetPaysTheSecondOnlyWhenThePlacesAreSetByHand() {
        Outcome outcome = BoardRules.evaluate(BoardRules.WINNER, Rules.empty(), FOUR, List.of(won(3, 4)),
                Map.of(3L, 1, 1L, 2, 2L, 3, 4L, 4), Map.of());

        assertThat(outcome.leaguePoints()).isEqualTo(Map.of(1L, 1, 2L, 0, 3L, 3, 4L, 0));
    }

    @Test
    void finalScoreRanksByPoints() {
        Outcome catan = BoardRules.evaluate(BoardRules.FINAL, Rules.empty(), FOUR, List.of(points(10, 7, 8, 7)));

        assertThat(placements(catan)).containsExactly(1, 3, 2, 3);
        assertThat(catan.leaguePoints()).containsEntry(1L, 3).containsEntry(3L, 1).containsEntry(2L, 0);
    }

    @Test
    void versusBestOfThreeCountsGamesAndASingleResultCanBeADraw() {
        Rules bestOfThree = rules(null, 2L, null, null, null);
        Outcome magic = BoardRules.evaluate(BoardRules.VERSUS, bestOfThree, TWO,
                List.of(won(1, 2), won(2, 2)));
        assertThat(magic.state().finished()).isFalse();
        assertThat(BoardRules.singleShot(BoardRules.VERSUS, bestOfThree)).isFalse();

        Outcome decided = BoardRules.evaluate(BoardRules.VERSUS, bestOfThree, TWO,
                List.of(won(1, 2), won(2, 2), won(1, 2)));
        assertThat(decided.state().finished()).isTrue();
        assertThat(placements(decided)).containsExactly(1, 2);

        Outcome warhammer = BoardRules.evaluate(BoardRules.VERSUS, Rules.empty(), TWO, List.of(points(85, 60)));
        assertThat(placements(warhammer)).containsExactly(1, 2);
        assertThat(warhammer.leaguePoints()).containsEntry(1L, 3).containsEntry(2L, 0);

        Outcome draw = BoardRules.evaluate(BoardRules.VERSUS, Rules.empty(), TWO, List.of(points(2, 2)));
        assertThat(draw.state().draw()).isTrue();
        assertThat(draw.leaguePoints()).containsEntry(1L, 1).containsEntry(2L, 1);
    }

    @Test
    void cooperativeEveryoneWinsOrLosesTogether() {
        Outcome win = BoardRules.evaluate(BoardRules.COOP, Rules.empty(), List.of(1L),
                List.of(new EntryInput(List.of(new Value(1L, 22L, true, null)))));
        assertThat(win.leaguePoints()).containsEntry(1L, 3);
        assertThat(win.state().leaderSideIds()).containsExactly(1L);

        Outcome loss = BoardRules.evaluate(BoardRules.COOP, Rules.empty(), List.of(1L),
                List.of(new EntryInput(List.of(new Value(1L, null, false, null)))));
        assertThat(loss.leaguePoints()).containsEntry(1L, 0);
        assertThat(loss.state().leaderSideIds()).isEmpty();
    }

    @Test
    void extrasAreAddedUpAndManualPlacementsWin() {
        EntryInput first = new EntryInput(List.of(new Value(1L, 10L, false, Map.of("ordagos", 1L)),
                new Value(2L, 5L, false, null)));
        EntryInput second = new EntryInput(List.of(new Value(1L, 10L, false, Map.of("ordagos", 2L)),
                new Value(2L, 5L, false, null)));
        Outcome outcome = BoardRules.evaluate(BoardRules.ROUND_POINTS, Rules.empty(), TWO, List.of(first, second),
                Map.of(2L, 1, 1L, 2));

        assertThat(outcome.side(1L).extras()).containsEntry("ordagos", 3L);
        assertThat(placements(outcome)).containsExactly(2, 1);
        assertThat(outcome.leaguePoints()).containsEntry(2L, 3).containsEntry(1L, 0);
    }

    @Test
    void customLeaguePointsTableApplies() {
        Rules table = new Rules(null, null, null, null, null, null, List.of(10, 6, 3), null, null, null, null, null,
                null, null);
        Outcome outcome = BoardRules.evaluate(BoardRules.FINAL, table, FOUR, List.of(points(4, 3, 2, 1)));

        assertThat(outcome.leaguePoints()).containsEntry(1L, 10).containsEntry(2L, 6).containsEntry(3L, 3)
                .containsEntry(4L, 0);
    }

    @Test
    void nothingRecordedMeansNoLeaderAndNotFinished() {
        Outcome outcome = BoardRules.evaluate(BoardRules.ROUND_POINTS, Rules.empty(), FOUR, List.of());

        assertThat(outcome.state().finished()).isFalse();
        assertThat(outcome.state().leaderSideIds()).isEmpty();
        assertThat(outcome.state().draw()).isFalse();
    }

    private static Rules league(String system, Boolean attendance, Integer weight) {
        return new Rules(null, null, null, null, null, null, null, null, null, system, attendance, weight, null,
                null);
    }

    @Test
    void sizeSystemGivesOnePointPerSideBeaten() {
        Outcome outcome = BoardRules.evaluate(BoardRules.FINAL, league("SIZE", null, null), FOUR,
                List.of(points(40, 30, 20, 10)));

        assertThat(outcome.leaguePoints()).containsEntry(1L, 3).containsEntry(2L, 2).containsEntry(3L, 1)
                .containsEntry(4L, 0);
    }

    @Test
    void gameSystemUsesTheScoreOfTheMatch() {
        Outcome outcome = BoardRules.evaluate(BoardRules.FINAL, league("GAME", null, null), FOUR,
                List.of(points(10, 8, 6, 2)));

        assertThat(outcome.leaguePoints()).containsEntry(1L, 10).containsEntry(4L, 2);
    }

    @Test
    void losingChipsSubtractsWhenTheGamePointsAreTheLeaguePoints() {
        Rules chips = new Rules("HIGH", null, null, null, null, null, null, null, null, "GAME", null, 2, "CHIPS", null);
        assertThat(BoardRules.evaluate(BoardRules.FINAL, chips, TWO, List.of(points(30, -30))).leaguePoints())
                .isEqualTo(Map.of(1L, 60, 2L, -60));
        // Fuera de las fichas, un total negativo sigue sin restar.
        assertThat(BoardRules.evaluate(BoardRules.FINAL, league("GAME", null, null), TWO, List.of(points(30, -30)))
                .leaguePoints()).isEqualTo(Map.of(1L, 30, 2L, 0));
    }

    @Test
    void weightMultipliesAndAttendanceAddsOnePoint() {
        Outcome outcome = BoardRules.evaluate(BoardRules.FINAL, league(null, true, 2), FOUR,
                List.of(points(4, 3, 2, 1)));

        assertThat(outcome.leaguePoints()).containsEntry(1L, 7).containsEntry(2L, 3).containsEntry(3L, 1)
                .containsEntry(4L, 1);
    }

    @Test
    void gamePointsAreNotLeaguePointsWhenTheLowestWins() {
        Rules fewest = new Rules("LOW", null, null, null, null, null, null, null, null, "GAME", null, null, null, null);
        Rules time = new Rules("LOW", null, null, null, null, null, null, null, null, "GAME", null, 2, "TIME", null);
        Rules most = new Rules("HIGH", null, null, null, null, null, null, null, null, "GAME", null, null, null, null);

        for (String sheet : List.of(BoardRules.FINAL, BoardRules.ROUND_POINTS)) {
            assertThat(BoardRules.evaluate(sheet, fewest, FOUR, List.of(points(10, 20, 30, 40))).leaguePoints())
                    .isEqualTo(Map.of(1L, 3, 2L, 1, 3L, 0, 4L, 0));
        }
        assertThat(BoardRules.evaluate(BoardRules.FINAL, time, TWO, List.of(points(300, 65))).leaguePoints())
                .isEqualTo(Map.of(1L, 0, 2L, 6));
        assertThat(BoardRules.evaluate(BoardRules.FINAL, most, FOUR, List.of(points(10, 20, 30, 40))).leaguePoints())
                .isEqualTo(Map.of(1L, 10, 2L, 20, 3L, 30, 4L, 40));
        // En un enfrentamiento cuentan las partidas ganadas, no los puntos: ahí sigue valiendo.
        assertThat(BoardRules.evaluate(BoardRules.VERSUS, fewest, TWO, List.of(points(3, 8))).leaguePoints())
                .isEqualTo(Map.of(1L, 1, 2L, 0));
    }

    @Test
    void manualSystemTakesThePointsGivenAtTheEnd() {
        Outcome outcome = BoardRules.evaluate(BoardRules.FINAL, league("MANUAL", true, 3), FOUR,
                List.of(points(4, 3, 2, 1)), java.util.Map.of(), java.util.Map.of(1L, 5, 3L, 2));

        assertThat(outcome.leaguePoints()).containsEntry(1L, 5).containsEntry(2L, 0).containsEntry(3L, 2);
    }

    @Test
    void eliminationRanksByTheOrderInWhichEachOneFalls() {
        Rules elimination = new Rules(null, null, null, null, null, null, null, null, null, null, null, null,
                "ELIMINATION", null);
        Outcome outcome = BoardRules.evaluate(BoardRules.ROUND_POINTS, elimination, FOUR,
                List.of(points(1, 1, 0, 1), points(1, 0, 0, 1), points(0, 0, 0, 1)));

        assertThat(outcome.state().finished()).isTrue();
        assertThat(outcome.state().reason()).isEqualTo("LAST_STANDING");
        assertThat(outcome.side(4L).placement()).isEqualTo(1);
        assertThat(outcome.side(1L).placement()).isEqualTo(2);
        assertThat(outcome.side(2L).placement()).isEqualTo(3);
        assertThat(outcome.side(3L).placement()).isEqualTo(4);
        assertThat(outcome.side(3L).eliminated()).isTrue();
        assertThat(outcome.side(4L).eliminated()).isFalse();
        assertThat(outcome.leaguePoints()).containsEntry(4L, 3).containsEntry(1L, 1).containsEntry(2L, 0);
    }

    @Test
    void countdownToZeroIgnoresARoundThatGoesPastZero() {
        Rules darts = new Rules("HIGH", null, 301L, "WIN", null, null, null, null, null, null, null, null,
                "COUNTDOWN", 301L);
        Outcome outcome = BoardRules.evaluate(BoardRules.ROUND_POINTS, darts, List.of(1L, 2L),
                List.of(points(200, 250), points(101, 60)));

        assertThat(outcome.side(1L).total()).isEqualTo(301);
        assertThat(outcome.side(2L).total()).isEqualTo(250);
        assertThat(outcome.side(1L).placement()).isEqualTo(1);
        assertThat(outcome.state().finished()).isTrue();
    }

    @Test
    void manualPointsAlsoDecideThePlacement() {
        Outcome outcome = BoardRules.evaluate(BoardRules.WINNER, league("MANUAL", false, 1), FOUR,
                List.of(points(1, 0, 0, 0)), java.util.Map.of(), java.util.Map.of(1L, 2, 2L, 5, 3L, 2));

        assertThat(outcome.side(2L).placement()).isEqualTo(1);
        assertThat(outcome.side(1L).placement()).isEqualTo(2);
        assertThat(outcome.side(3L).placement()).isEqualTo(2);
        assertThat(outcome.side(4L).placement()).isEqualTo(4);
    }

    @Test
    void betweenTwoWithTheSameManualPointsTheScoreDecides() {
        for (int given : new int[]{0, 2}) {
            Outcome won = BoardRules.evaluate(BoardRules.VERSUS, league("MANUAL", false, 1), List.of(1L, 2L),
                    List.of(points(5, 3)), java.util.Map.of(), java.util.Map.of(1L, given, 2L, given));
            assertThat(won.state().draw()).isFalse();
            assertThat(won.side(1L).placement()).isEqualTo(1);
            assertThat(won.side(2L).placement()).isEqualTo(2);
            assertThat(won.leaguePoints()).containsEntry(1L, given).containsEntry(2L, given);

            Outcome level = BoardRules.evaluate(BoardRules.VERSUS, league("MANUAL", false, 1), List.of(1L, 2L),
                    List.of(points(1, 1)), java.util.Map.of(), java.util.Map.of(1L, given, 2L, given));
            assertThat(level.state().draw()).isTrue();
        }
    }

    /** Partidas de puntos al azar, rehechas aparte: total, puesto compartido en los empates y puntos de cada reparto. */
    @Test
    void randomScoresGiveTheExpectedPlacementsAndLeaguePoints() {
        java.util.Random random = new java.util.Random(24);
        for (int attempt = 0; attempt < 2_000; attempt++) {
            int sides = random.nextInt(1, 7);
            List<Long> ids = java.util.stream.LongStream.rangeClosed(1, sides).boxed().toList();
            boolean last = random.nextBoolean();
            boolean low = random.nextBoolean();
            String system = List.of("TABLE", "SIZE", "GAME", "MANUAL").get(random.nextInt(4));
            boolean attendance = random.nextBoolean();
            int weight = random.nextInt(1, 4);
            List<Integer> table = List.of(5, 3, 1);
            Rules rules = new Rules(low ? "LOW" : "HIGH", null, null, null, null, null, table, 2, null, system,
                    attendance, weight, null, null);
            List<EntryInput> entries = new ArrayList<>();
            long[] totals = new long[sides];
            for (int entry = last ? 1 : random.nextInt(1, 5); entry > 0; entry--) {
                long[] round = random.longs(sides, -3, 6).toArray();
                for (int side = 0; side < sides; side++) totals[side] += round[side];
                entries.add(points(round));
            }
            Map<Long, Integer> given = new java.util.HashMap<>();
            if ("MANUAL".equals(system)) ids.forEach(id -> given.put(id, random.nextInt(0, 6)));
            String sheet = last ? BoardRules.FINAL : BoardRules.ROUND_POINTS;
            Outcome outcome = BoardRules.evaluate(sheet, rules, ids, entries, Map.of(), given);
            // En el mismo orden o en otro, las rondas suman lo mismo: corregir una no depende de cuándo se apuntó.
            assertThat(BoardRules.evaluate(sheet, rules, ids, entries.reversed(), Map.of(), given).leaguePoints())
                    .isEqualTo(outcome.leaguePoints());

            for (int side = 0; side < sides; side++) {
                // A mano mandan los puntos dados; entre dos con los mismos, el marcador.
                java.util.function.IntToLongFunction rank = index -> {
                    long score = low ? -totals[index] : totals[index];
                    return "MANUAL".equals(system) ? given.get(index + 1L) * 1_000L + (sides == 2 ? score : 0) : score;
                };
                long mine = rank.applyAsLong(side);
                int ahead = 0;
                int behind = 0;
                for (int other = 0; other < sides; other++) {
                    long theirs = rank.applyAsLong(other);
                    if (theirs > mine) ahead++;
                    if (theirs < mine) behind++;
                }
                boolean draw = java.util.Arrays.stream(totals).distinct().count() == 1;
                int base = switch (system) {
                    case "SIZE" -> behind;
                    case "GAME" -> low ? byTable(table, ahead, sides, draw) : (int) Math.max(0, totals[side]);
                    case "MANUAL" -> given.get(side + 1L);
                    default -> byTable(table, ahead, sides, draw);
                };
                int expected = sides == 1 ? 0 : "MANUAL".equals(system) ? base : base * weight + (attendance ? 1 : 0);
                String when = sheet + " " + system + " " + java.util.Arrays.toString(totals) + (low ? " menos" : " más");
                assertThat(outcome.side(side + 1L).total()).as(when).isEqualTo(totals[side]);
                assertThat(outcome.side(side + 1L).placement()).as(when).isEqualTo(ahead + 1);
                assertThat(outcome.leaguePoints().get(side + 1L)).as(when).isEqualTo(expected);
            }
        }
    }

    /** Empate general, 2; entre dos solo suma quien gana; si no, la tabla. */
    private static int byTable(List<Integer> table, int ahead, int sides, boolean draw) {
        if (draw) return 2;
        if (sides == 2) return ahead == 0 ? table.getFirst() : 0;
        return ahead < table.size() ? table.get(ahead) : 0;
    }
}
