
package app.porrapp.service.league;

import app.porrapp.dto.PokerDTO.*;
import app.porrapp.model.PokerSession;
import app.porrapp.exception.BusinessException;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PokerTournamentTest {
    @Test
    void closesWithStacksAndSharesTiedPrizesWithoutLosingCents() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(
                Action.CLOSE, 0L, null, List.of(
                new FinalStack(1, 150),
                new FinalStack(2, 150))), 1000);
        var result = PokerTournament.view(session, 1000);
        assertThat(result.closedAt()).isEqualTo(1000);
        assertThat(result.clock().endsAt()).isNull();
        assertThat(result.results()).extracting(Result::place).containsExactly(1, 1, 3);
        assertThat(result.results()).extracting(Result::finalChips).containsExactly(150L, 150L, 0L);
        assertThat(result.results().stream().mapToLong(Result::prizeCents).sum()).isEqualTo(303);
    }

    @Test
    void ranksSurvivorsByChipsAndKeepsEliminatedPlaces() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(
                Action.CLOSE, 0L, null, List.of(
                new FinalStack(1, 100),
                new FinalStack(2, 200))), 1000);
        assertThat(PokerTournament.view(session, 1000).results())
                .extracting(Result::playerId).containsExactly(2L, 1L, 3L);
    }

    @Test
    void rejectsMissingDuplicateAndIncorrectStackTotals() {
        for (var stacks : List.of(
                List.of(new FinalStack(1, 300)),
                List.of(new FinalStack(1, 150), new FinalStack(1, 150)),
                List.of(new FinalStack(1, 100), new FinalStack(2, 100)))) {
            var session = activeSession();
            assertThatThrownBy(() -> PokerTournament.apply(session,
                    new Command(Action.CLOSE, 0L, null, stacks), 1000))
                    .isInstanceOf(BusinessException.class);
            assertThat(session.getClosedAt()).isNull();
        }
    }

    @Test
    void rebuysWithoutLimitKeepGoingAndLimitedOnesStop() {
        var unlimited = activeSession();
        unlimited.setSettings(new Settings(101, 100, new Extra(100, 100, null, 1), null,
                List.of(70, 30), List.of(new BlindLevel(10, 1, 2, 0))));
        for (int i = 0; i < 25; i++) {
            PokerTournament.apply(unlimited, new Command(Action.REBUY, 0L, 1L), 1000);
        }
        assertThat(unlimited.getEntries().getFirst().rebuys()).isEqualTo(25);

        var limited = activeSession();
        limited.setSettings(new Settings(101, 100, new Extra(100, 100, 2, 1), null,
                List.of(70, 30), List.of(new BlindLevel(10, 1, 2, 0))));
        PokerTournament.apply(limited, new Command(Action.REBUY, 0L, 1L), 1000);
        PokerTournament.apply(limited, new Command(Action.REBUY, 0L, 1L), 1000);
        assertThatThrownBy(() -> PokerTournament.apply(limited, new Command(Action.REBUY, 0L, 1L), 1000))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void extrasNotedByHandOverTheLimitDoNotBlockLaterEdits() {
        var session = activeSession();
        var settings = new Settings(101, 100, new Extra(100, 100, 2, 1), null, List.of(70, 30),
                List.of(new BlindLevel(10, 1, 2, 0)));
        session.setSettings(settings);
        session.setEntries(List.of(new Entry(1, "Ana", 3, 0), new Entry(2, "Luis", 1, 0), new Entry(3, "Paz", 0, 0)));

        PokerTournament.editLive(session, settings, 1000);

        // Bajar el límite por debajo de lo apuntado, o quitar las recompras, sigue sin caber.
        for (Extra rebuy : java.util.Arrays.asList(null, new Extra(100, 100, 1, 1))) {
            var fits = new java.util.ArrayList<>(session.getEntries());
            fits.set(0, new Entry(1, "Ana", 2, 0));
            var other = activeSession();
            other.setSettings(settings);
            other.setEntries(fits);
            assertThatThrownBy(() -> PokerTournament.editLive(other, new Settings(101, 100, rebuy, null,
                    List.of(70, 30), settings.levels()), 1000)).isInstanceOf(BusinessException.class);
        }

        session.setEliminations(List.of(3L, 2L));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), 1000);
        var day = java.time.LocalDate.of(2026, 12, 1);
        PokerTournament.editResults(session, new EditResults(day, 0L, List.of(new ResultEdit(1, 3, 0),
                new ResultEdit(2, 1, 0), new ResultEdit(3, 0, 0))));
        assertThat(session.getScheduledOn()).isEqualTo(day);
        assertThatThrownBy(() -> PokerTournament.editResults(session, new EditResults(day, 0L, List.of(
                new ResultEdit(1, 4, 0), new ResultEdit(2, 1, 0), new ResultEdit(3, 0, 0)))))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void undoingTheRebuyThatBroughtAPlayerBackReturnsThemToTheirPlace() {
        var session = activeSession();
        session.setSettings(new Settings(101, 100, new Extra(100, 100, null, 1), null, List.of(70, 30),
                List.of(new BlindLevel(10, 1, 2, 0))));
        session.setEntries(List.of(new Entry(1, "Ana", 0, 0), new Entry(2, "Luis", 1, 0), new Entry(3, "Paz", 0, 0),
                new Entry(4, "Eva", 0, 0), new Entry(5, "Leo", 0, 0)));
        session.setEliminations(List.of(3L, 2L));
        PokerTournament.apply(session, new Command(Action.REBUY, 0L, 2L), 1000);
        PokerTournament.apply(session, new Command(Action.ELIMINATE, 0L, 4L), 1000);
        assertThat(session.getEliminations()).containsExactly(3L, 4L);

        // Otra recompra más tarde: deshacerla no lo elimina, porque no fue la que lo devolvió a la mesa.
        PokerTournament.apply(session, new Command(Action.REBUY, 0L, 2L), 1000);
        PokerTournament.apply(session, new Command(Action.UNDO_REBUY, 0L, 2L), 1000);
        assertThat(session.getEliminations()).containsExactly(3L, 4L);

        PokerTournament.apply(session, new Command(Action.UNDO_REBUY, 0L, 2L), 1000);
        assertThat(session.getEliminations()).containsExactly(3L, 2L, 4L);
        assertThat(session.getEntries().get(1).rebuys()).isEqualTo(1);

        // La recompra que ya llevaba de antes tampoco lo mueve.
        PokerTournament.apply(session, new Command(Action.UNDO_REBUY, 0L, 2L), 1000);
        assertThat(session.getEliminations()).containsExactly(3L, 2L, 4L);
    }

    @Test
    void theOnlyPlayerLeftCannotBeSentBackToTheEliminated() {
        var session = activeSession();
        session.setSettings(new Settings(101, 100, new Extra(100, 100, null, 1), null, List.of(70, 30),
                List.of(new BlindLevel(10, 1, 2, 0))));
        session.setEliminations(List.of(3L));
        PokerTournament.apply(session, new Command(Action.REBUY, 0L, 3L), 1000);
        PokerTournament.apply(session, new Command(Action.ELIMINATE, 0L, 1L), 1000);
        PokerTournament.apply(session, new Command(Action.ELIMINATE, 0L, 2L), 1000);

        assertThatThrownBy(() -> PokerTournament.apply(session, new Command(Action.UNDO_REBUY, 0L, 3L), 1000))
                .isInstanceOf(BusinessException.class);
        assertThat(session.getEntries().get(2).rebuys()).isEqualTo(1);
    }

    @Test
    void addOnsFollowTheirOwnLimitPerPlayer() {
        var limited = activeSession();
        var levels = List.of(new BlindLevel(10, 1, 2, 0));
        limited.setSettings(new Settings(101, 100, null, new Extra(100, 100, 2, 1), List.of(70, 30), levels));
        PokerTournament.validate(limited.getSettings());
        PokerTournament.apply(limited, new Command(Action.ADD_ON, 0L, 1L), 1000);
        PokerTournament.apply(limited, new Command(Action.ADD_ON, 0L, 1L), 1000);
        assertThatThrownBy(() -> PokerTournament.apply(limited, new Command(Action.ADD_ON, 0L, 1L), 1000))
                .isInstanceOf(BusinessException.class);
        assertThat(limited.getEntries().getFirst().addOns()).isEqualTo(2);

        var unlimited = activeSession();
        unlimited.setSettings(new Settings(101, 100, null, new Extra(100, 100, null, 1), List.of(70, 30), levels));
        PokerTournament.validate(unlimited.getSettings());
        for (int i = 0; i < 5; i++) {
            PokerTournament.apply(unlimited, new Command(Action.ADD_ON, 0L, 1L), 1000);
        }
        assertThat(unlimited.getEntries().getFirst().addOns()).isEqualTo(5);
    }

    @Test
    void theBreakRightAfterTheCutoffStillAllowsBuying() {
        var session = activeSession();
        var pause = new BlindLevel(10, 0, 0, 0);
        session.setSettings(new Settings(101, 100, new Extra(100, 100, null, 1), null, List.of(70, 30),
                List.of(new BlindLevel(10, 1, 2, 0), pause, new BlindLevel(10, 2, 4, 0))));
        session.setBlindClock(new BlindClock(1, null, 600000));
        PokerTournament.apply(session, new Command(Action.REBUY, 0L, 1L), 1000);
        assertThat(session.getEntries().getFirst().rebuys()).isEqualTo(1);

        session.setBlindClock(new BlindClock(2, null, 600000));
        assertThatThrownBy(() -> PokerTournament.apply(session, new Command(Action.REBUY, 0L, 1L), 1000))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void anyEliminationCanBeUndoneAndARebuyBringsThePlayerBack() {
        var session = activeSession();
        session.setSettings(new Settings(101, 100, new Extra(100, 100, null, 1), null,
                List.of(70, 30), List.of(new BlindLevel(10, 1, 2, 0))));
        PokerTournament.apply(session, new Command(Action.ELIMINATE, 0L, 1L), 1000);

        PokerTournament.apply(session, new Command(Action.UNDO_ELIMINATION, 0L, 3L), 1000);
        assertThat(session.getEliminations()).containsExactly(1L);
        assertThatThrownBy(() -> PokerTournament.apply(session, new Command(Action.UNDO_ELIMINATION, 0L, 3L), 1000))
                .isInstanceOf(BusinessException.class);

        PokerTournament.apply(session, new Command(Action.REBUY, 0L, 1L), 1000);
        assertThat(session.getEliminations()).isEmpty();
        assertThat(session.getEntries().getFirst().rebuys()).isEqualTo(1);
    }

    @Test
    void prizesCanBeChangedDuringTheTournament() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, List.of(50, 30, 20)), 1000);
        assertThat(session.getSettings().prizeShares()).containsExactly(50, 30, 20);
        assertThat(PokerTournament.view(session, 1000).prizes()).containsExactly(153L, 90L, 60L);
        for (var shares : List.of(List.of(60, 30), List.of(40, 30, 20, 10))) {
            assertThatThrownBy(() -> PokerTournament.apply(session,
                    new Command(Action.SET_PRIZES, 0L, null, null, shares), 1000))
                    .isInstanceOf(BusinessException.class);
        }
        assertThat(session.getSettings().prizeShares()).containsExactly(50, 30, 20);
    }

    @Test
    void fixedAmountsKeepTheRemainderApartAndNeverExceedThePot() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(150L, 100L)), 1000);
        assertThat(session.getSettings().prizeAmounts()).containsExactly(150L, 100L);
        assertThat(session.getSettings().prizeShares()).containsExactly(70, 30);
        assertThat(PokerTournament.view(session, 1000).prizes()).containsExactly(150L, 100L);
        for (var amounts : List.of(List.of(300L, 4L), List.of(1L, 1L, 1L, 1L))) {
            assertThatThrownBy(() -> PokerTournament.apply(session,
                    new Command(Action.SET_PRIZES, 0L, null, null, null, amounts), 1000))
                    .isInstanceOf(BusinessException.class);
        }
        assertThatThrownBy(() -> PokerTournament.apply(session,
                new Command(Action.SET_PRIZES, 0L, null, null, List.of(100), List.of(303L)), 1000))
                .isInstanceOf(BusinessException.class);

        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, List.of(100)), 1000);
        assertThat(session.getSettings().prizeAmounts()).isNull();
        assertThat(PokerTournament.view(session, 1000).prizes()).containsExactly(303L);
    }

    @Test
    void closingSavesTheAgreedPrizes() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null,
                List.of(new FinalStack(1, 200), new FinalStack(2, 100)), null, List.of(200L, 103L)), 1000);
        assertThat(PokerTournament.view(session, 1000).results())
                .extracting(Result::prizeCents).containsExactly(200L, 103L, 0L);

        var tooMuch = activeSession();
        assertThatThrownBy(() -> PokerTournament.apply(tooMuch, new Command(Action.CLOSE, 0L, null,
                List.of(new FinalStack(1, 200), new FinalStack(2, 100)), null, List.of(300L, 100L)), 1000))
                .isInstanceOf(BusinessException.class);
        assertThat(tooMuch.getClosedAt()).isNull();
    }

    @Test
    void closingWithHandPickedPayoutsKeepsTheLeftoverWithoutCheckingThePot() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null,
                List.of(new FinalStack(1, 200), new FinalStack(2, 100)), null, null, List.of(
                new Payout(1, 150, new BigDecimal("4")), new Payout(2, 100, new BigDecimal("4")))), 1000);
        var view = PokerTournament.view(session, 1000);
        assertThat(view.results()).extracting(Result::prizeCents).containsExactly(150L, 100L, 0L);
        assertThat(view.results()).extracting(Result::points)
                .containsExactly(new BigDecimal("4.00"), new BigDecimal("4.00"), new BigDecimal("0.00"));
        assertThat(view.leftoverCents()).isEqualTo(53);

        var overPot = activeSession();
        PokerTournament.apply(overPot, new Command(Action.CLOSE, 0L, null,
                List.of(new FinalStack(1, 200), new FinalStack(2, 100)), null, null,
                List.of(new Payout(1, 400, BigDecimal.ONE))), 1000);
        assertThat(PokerTournament.view(overPot, 1000).leftoverCents()).isEqualTo(-97);

        var stranger = activeSession();
        assertThatThrownBy(() -> PokerTournament.apply(stranger, new Command(Action.CLOSE, 0L, null,
                List.of(new FinalStack(1, 200), new FinalStack(2, 100)), null, null,
                List.of(new Payout(9, 100, BigDecimal.ONE))), 1000)).isInstanceOf(BusinessException.class);
    }

    @Test
    void aPactWithoutCountingChipsSharesFirstPlace() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null, null, null, null, List.of(
                new Payout(1, 150, new BigDecimal("4.5")), new Payout(2, 150, new BigDecimal("4.5")))), 1000);
        var view = PokerTournament.view(session, 1000);
        assertThat(view.results()).extracting(Result::place).containsExactly(1, 1, 3);
        assertThat(view.results()).extracting(Result::prizeCents).containsExactly(150L, 150L, 0L);

        var noPact = activeSession();
        assertThatThrownBy(() -> PokerTournament.apply(noPact, new Command(Action.CLOSE, 0L, null, null), 1000))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void pointsFollowThePlaceWhenNothingWasPickedAndTiesShareThem() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null,
                List.of(new FinalStack(1, 150), new FinalStack(2, 150))), 1000);
        var view = PokerTournament.view(session, 1000);
        assertThat(view.results()).extracting(Result::points)
                .containsExactly(new BigDecimal("4.50"), new BigDecimal("4.50"), new BigDecimal("0.00"));
        assertThat(view.leftoverCents()).isZero();
        assertThat(PokerTournament.pointsScale(1)).containsExactly(900L);
        assertThat(PokerTournament.pointsScale(3)).containsExactly(500L, 300L, 100L);
        assertThat(PokerTournament.pointsScale(5)).containsExactly(500L, 300L, 100L);
    }

    @Test
    void customPointsReplaceTheScaleAndOnlyCountPaidPlaces() {
        var custom = new Settings(100, 100, null, null, List.of(60, 40), List.of(new BlindLevel(10, 1, 2, 0)),
                null, null, null, List.of(10, 2, 1));
        assertThat(PokerTournament.points(custom)).containsExactly(1000L, 200L);
        assertThat(PokerTournament.points(custom.withPrizes(List.of(100), null))).containsExactly(1000L);
    }

    @Test
    void editingAClosedTournamentKeepsTheStacksEvenIfTheOrderChanges() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null,
                List.of(new FinalStack(1, 200), new FinalStack(2, 100))), 1000);
        var day = java.time.LocalDate.of(2026, 11, 7);
        PokerTournament.editResults(session, new EditResults(day, 0L, List.of(
                new ResultEdit(1, 0, 0), new ResultEdit(2, 0, 0), new ResultEdit(3, 0, 0))));
        assertThat(session.getScheduledOn()).isEqualTo(day);
        assertThat(PokerTournament.view(session, 1000).results()).extracting(Result::finalChips)
                .containsExactly(200L, 100L, 0L);

        PokerTournament.editResults(session, new EditResults(day, 0L, List.of(
                new ResultEdit(3, 0, 0), new ResultEdit(1, 0, 0), new ResultEdit(2, 0, 0))));
        var reordered = PokerTournament.view(session, 1000);
        assertThat(reordered.results()).extracting(Result::playerId).containsExactly(3L, 1L, 2L);
        assertThat(reordered.results()).extracting(Result::place).containsExactly(1, 2, 3);
        assertThat(reordered.results()).extracting(Result::finalChips).containsExactly(0L, 200L, 100L);

        assertThatThrownBy(() -> PokerTournament.editResults(session, new EditResults(day, 0L, List.of(
                new ResultEdit(3, 1, 0), new ResultEdit(1, 0, 0), new ResultEdit(2, 0, 0)))))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> PokerTournament.editResults(session, new EditResults(day, 0L, List.of(
                new ResultEdit(3, 0, 0), new ResultEdit(3, 0, 0), new ResultEdit(2, 0, 0)))))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void clearingStacksKeepsThePayoutsAndLeavesTheSurvivorsAsADeal() {
        var session = activeSession();
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null,
                List.of(new FinalStack(1, 200), new FinalStack(2, 100))), 1000);
        var day = java.time.LocalDate.of(2026, 11, 7);
        PokerTournament.editResults(session, new EditResults(day, 0L, List.of(
                new ResultEdit(1, 0, 0, 200L, new BigDecimal("5")),
                new ResultEdit(2, 0, 0, 100L, new BigDecimal("4")),
                new ResultEdit(3, 0, 0, 0L, BigDecimal.ZERO)), null, null, null, true));
        var cleared = PokerTournament.view(session, 1000);
        assertThat(cleared.results()).extracting(Result::finalChips).containsOnlyNulls();
        assertThat(cleared.results()).extracting(Result::place).containsExactly(1, 1, 3);
        assertThat(cleared.results()).extracting(Result::prizeCents).containsExactly(200L, 100L, 0L);
    }

    @Test
    void liveEditAddsRebuysAndKeepsWhatWasPlayedOfTheCurrentLevel() {
        var session = activeSession();
        // A los 4 minutos del nivel de 10 se alarga a 15: quedan 11.
        PokerTournament.editLive(session, new Settings(200, 100, new Extra(100, 100, null, 1), null,
                List.of(70, 30), List.of(new BlindLevel(15, 1, 2, 0))), 240001L);
        assertThat(session.getSettings().buyInCents()).isEqualTo(200);
        assertThat(session.getBlindClock().remainingMs()).isEqualTo(660000);
        assertThat(session.getBlindClock().endsAt()).isEqualTo(240001L + 660000);
        PokerTournament.apply(session, new Command(Action.REBUY, 0L, 1L), 240001L);
        assertThat(session.getEntries().getFirst().rebuys()).isEqualTo(1);
    }

    @Test
    void liveEditRejectsDroppingTheCurrentLevelOrRebuysAlreadyMade() {
        var session = activeSession();
        session.setSettings(new Settings(101, 100, new Extra(100, 100, null, 2), null,
                List.of(70, 30), List.of(new BlindLevel(10, 1, 2, 0), new BlindLevel(10, 2, 4, 0))));
        session.setBlindClock(new BlindClock(1, 600001L, 600000));
        PokerTournament.apply(session, new Command(Action.REBUY, 0L, 1L), 1000);
        assertThatThrownBy(() -> PokerTournament.editLive(session, new Settings(101, 100, new Extra(100, 100, null, 1),
                null, List.of(70, 30), List.of(new BlindLevel(10, 1, 2, 0))), 1000))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> PokerTournament.editLive(session, new Settings(101, 100, null, null,
                List.of(70, 30), List.of(new BlindLevel(10, 1, 2, 0), new BlindLevel(10, 2, 4, 0))), 1000))
                .isInstanceOf(BusinessException.class);
        assertThat(session.getSettings().rebuy()).isNotNull();
    }

    @Test
    void removingAPlayerMidTournamentAlsoForgetsTheirElimination() {
        var session = activeSession();
        PokerTournament.removeEntry(session, 3L);
        assertThat(session.getEntries()).extracting(Entry::playerId).containsExactly(1L, 2L);
        assertThat(session.getEliminations()).isEmpty();
    }

    @Test
    void morePlacesThanPlayersNeverBlocksTheCloseAndTheOrphanPrizeIsLeftApart() {
        var session = activeSession();
        var rules = session.getSettings();
        var three = new Settings(1000, 100, null, null, List.of(50, 30, 20), rules.levels());
        session.setSettings(three);
        PokerTournament.removeEntry(session, 3L);
        // Con un premio de más se guardan los demás ajustes, pero no se añade otro.
        PokerTournament.editLive(session, new Settings(2000, 100, null, null, List.of(50, 30, 20), rules.levels()), 1000);
        assertThatThrownBy(() -> PokerTournament.editLive(session,
                new Settings(2000, 100, null, null, List.of(40, 30, 20, 10), rules.levels()), 1000))
                .hasMessageStartingWith("Hay más puestos premiados que jugadores");
        assertThatThrownBy(() -> PokerTournament.apply(session,
                new Command(Action.SET_PRIZES, 0L, null, null, List.of(60, 30, 10)), 1000))
                .hasMessageStartingWith("Hay más puestos premiados que jugadores");
        PokerTournament.apply(session, new Command(Action.ELIMINATE, 0L, 2L), 1000);
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null, null, List.of(50, 30, 20)), 1000);
        var closed = PokerTournament.view(session, 1000);
        assertThat(closed.results()).extracting(Result::prizeCents).containsExactly(2000L, 1200L);
        assertThat(closed.leftoverCents()).isEqualTo(800);
    }

    @Test
    void theLastPlayerInPlayCannotBeRemovedFromTheTable() {
        var session = activeSession();
        session.setEliminations(List.of(3L, 2L));
        assertThatThrownBy(() -> PokerTournament.removeEntry(session, 1L)).isInstanceOf(BusinessException.class);
        PokerTournament.removeEntry(session, 2L);
        assertThat(session.getEntries()).extracting(Entry::playerId).containsExactly(1L, 3L);
    }

    @Test
    void theClockStopsWithTheLastEliminationAndGoesOnIfItIsUndone() {
        var session = activeSession();
        session.setEliminations(List.of(3L));
        session.setBlindClock(new BlindClock(0, 601_000L, 600_000));
        PokerTournament.apply(session, new Command(Action.ELIMINATE, 0L, 2L), 101_000);
        assertThat(session.getBlindClock()).isEqualTo(new BlindClock(0, null, 500_000, true));
        PokerTournament.apply(session, new Command(Action.UNDO_ELIMINATION, 0L, 2L), 900_000);
        assertThat(session.getBlindClock()).isEqualTo(new BlindClock(0, 1_400_000L, 500_000));

        // También si quien vuelve a sentarse es quien se quitó de la mesa.
        long real = System.currentTimeMillis();
        session.setBlindClock(new BlindClock(0, real + 500_000, 500_000));
        var entries = session.getEntries();
        PokerTournament.removeEntry(session, 2L);
        assertThat(session.getBlindClock().endsAt()).isNull();
        PokerTournament.seat(session, entries, real);
        assertThat(session.getBlindClock().endsAt()).isNotNull();

        // Si lo habían parado a mano, sigue parado.
        PokerTournament.apply(session, new Command(Action.PAUSE, 0L, null), 900_000);
        PokerTournament.apply(session, new Command(Action.ELIMINATE, 0L, 2L), 900_000);
        PokerTournament.apply(session, new Command(Action.UNDO_ELIMINATION, 0L, 2L), 900_000);
        assertThat(session.getBlindClock().endsAt()).isNull();
    }

    @Test
    void setExtrasIgnoresCutoffAndLimitButNotTheTechnicalCap() {
        var session = activeSession();
        session.setSettings(new Settings(101, 100, new Extra(100, 100, 1, 1), null,
                List.of(70, 30), List.of(new BlindLevel(10, 1, 2, 0), new BlindLevel(10, 2, 4, 0))));
        session.setBlindClock(new BlindClock(1, 600001L, 600000));
        // Un add-on que el torneo no tiene no se puede sumar: no pagaría nada y daría puntos.
        assertThatThrownBy(() -> PokerTournament.apply(session, Command.setExtras(0L, 1L, 5, 2), 1000))
                .isInstanceOf(BusinessException.class).hasMessage("Este torneo no tiene add-ons");
        PokerTournament.apply(session, Command.setExtras(0L, 1L, 5, 0), 1000);
        assertThat(session.getEntries().getFirst()).extracting(Entry::rebuys, Entry::addOns).containsExactly(5, 0);
        PokerTournament.apply(session, Command.setExtras(0L, 1L, 0, 0), 1000);
        assertThat(session.getEntries().getFirst()).extracting(Entry::rebuys, Entry::addOns).containsExactly(0, 0);
        assertThatThrownBy(() -> PokerTournament.apply(session, Command.setExtras(0L, 9L, 1, 1), 1000))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void swappingAPlayerInheritsExtrasAndEliminationPlace() {
        var session = activeSession();
        session.setEntries(List.of(new Entry(1, "Ana", 2, 1), new Entry(2, "Luis", 0, 0),
                new Entry(3, "Paz", 1, 0)));
        PokerTournament.swapPlayer(session, 3L, 7L, "Marta");
        assertThat(session.getEntries()).extracting(Entry::playerId).containsExactly(1L, 2L, 7L);
        assertThat(session.getEntries().get(2)).extracting(Entry::name, Entry::rebuys).containsExactly("Marta", 1);
        assertThat(session.getEliminations()).containsExactly(7L);
        PokerTournament.swapPlayer(session, 1L, 8L, "Lauri");
        assertThat(session.getEntries().getFirst()).extracting(Entry::name, Entry::rebuys, Entry::addOns)
                .containsExactly("Lauri", 2, 1);
        assertThatThrownBy(() -> PokerTournament.swapPlayer(session, 1L, 2L, "Luis"))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> PokerTournament.swapPlayer(session, 8L, 7L, "Marta"))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void setClockGoesToAnyLevelBackwardsToo() {
        var session = activeSession();
        var levels = List.of(new BlindLevel(10, 1, 2, 0), new BlindLevel(10, 2, 4, 0), new BlindLevel(10, 4, 8, 0));
        session.setSettings(new Settings(101, 100, null, null, List.of(70, 30), levels));
        session.setBlindClock(new BlindClock(2, 1000L + 300_000, 300_000));
        PokerTournament.apply(session, Command.setClock(0L, 0, 120_000), 1000);
        assertThat(session.getBlindClock()).isEqualTo(new BlindClock(0, 121_000L, 120_000));
        session.setBlindClock(new BlindClock(1, null, 200_000));
        PokerTournament.apply(session, Command.setClock(0L, 2, 90_000), 1000);
        assertThat(session.getBlindClock()).isEqualTo(new BlindClock(2, null, 90_000));
        PokerTournament.apply(session, Command.setClock(0L, 1, 99_000_000), 1000);
        assertThat(session.getBlindClock().remainingMs()).isEqualTo(600_000);
        assertThatThrownBy(() -> PokerTournament.apply(session, Command.setClock(0L, 3, 1000), 1000))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void setEliminationsFixesWhoFellAndInWhatOrder() {
        var session = activeSession();
        PokerTournament.apply(session, Command.setEliminations(0L, List.of(2L, 3L)), 1000);
        assertThat(session.getEliminations()).containsExactly(2L, 3L);
        PokerTournament.apply(session, Command.setEliminations(0L, List.of()), 1000);
        assertThat(session.getEliminations()).isEmpty();
        for (var bad : List.of(List.of(1L, 2L, 3L), List.of(2L, 2L), List.of(9L))) {
            assertThatThrownBy(() -> PokerTournament.apply(session, Command.setEliminations(0L, bad), 1000))
                    .isInstanceOf(BusinessException.class);
        }
    }

    @Test
    void reopeningAClosedTournamentDropsPayoutsButKeepsExtrasAndTheStacksOfTheDeal() {
        var session = activeSession();
        session.setEntries(List.of(new Entry(1, "Ana", 1, 0), new Entry(2, "Luis", 0, 0), new Entry(3, "Paz", 0, 0)));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null, List.of(
                new FinalStack(1, 150), new FinalStack(2, 150))), 1000);
        assertThat(session.getClosedAt()).isNotNull();
        PokerTournament.reopen(session);
        assertThat(session.getClosedAt()).isNull();
        assertThat(session.getEntries()).extracting(Entry::finalChips).containsExactly(150L, 150L, null);
        assertThat(session.getEntries()).extracting(Entry::prizeCents).containsOnlyNulls();
        assertThat(session.getEntries().getFirst().rebuys()).isEqualTo(1);
        assertThat(session.getEliminations()).containsExactly(3L);

        // Si al volver a cerrar no se cuentan, las de antes no deciden los puestos.
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null, null, null, null, List.of(
                new Payout(1, 200, BigDecimal.ONE), new Payout(2, 204, BigDecimal.ONE))), 2000);
        var closed = PokerTournament.view(session, 2000);
        assertThat(closed.results()).extracting(Result::finalChips).containsOnlyNulls();
        assertThat(closed.results()).extracting(Result::place).containsExactly(1, 1, 3);
    }

    /** Ana y Luis pactan empatados a fichas; Paz, Eva y Leo cayeron antes. */
    private PokerSession tiedDeal() {
        var session = activeSession();
        session.setEntries(List.of(new Entry(1, "Ana", 0, 0), new Entry(2, "Luis", 0, 0), new Entry(3, "Paz", 0, 0),
                new Entry(4, "Eva", 0, 0), new Entry(5, "Leo", 0, 0)));
        session.setEliminations(List.of(5L, 4L, 3L));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null, List.of(
                new FinalStack(1, 250), new FinalStack(2, 250)), null, null, List.of(
                new Payout(1, 200, BigDecimal.ONE), new Payout(2, 200, BigDecimal.ONE),
                new Payout(3, 105, BigDecimal.ONE))), 1000);
        return session;
    }

    private static ResultEdit placed(long player, long prize, Integer place) {
        return new ResultEdit(player, 0, 0, prize, BigDecimal.ONE, place);
    }

    @Test
    void movingOneClosedResultKeepsTheOthersTiesStacksAndTheDeal() {
        var day = java.time.LocalDate.of(2026, 11, 7);
        // Con los puestos (la web de ahora) y sin ellos (una abierta de antes): Leo pasa del 5.º al 4.º.
        for (boolean explicit : new boolean[] {true, false}) {
            var session = tiedDeal();
            PokerTournament.editResults(session, new EditResults(day, 0L, List.of(
                    placed(1, 200, explicit ? 1 : null), placed(2, 200, explicit ? 1 : null),
                    placed(3, 105, explicit ? 3 : null), placed(5, 0, explicit ? 4 : null),
                    placed(4, 0, explicit ? 5 : null))));
            var view = PokerTournament.view(session, 1000);
            assertThat(view.results()).extracting(Result::playerId).containsExactly(1L, 2L, 3L, 5L, 4L);
            assertThat(view.results()).extracting(Result::place).containsExactly(1, 1, 3, 4, 5);
            assertThat(view.results()).extracting(Result::finalChips).containsExactly(250L, 250L, 0L, 0L, 0L);
            assertThat(view.results().stream().mapToLong(Result::prizeCents).sum() + view.leftoverCents())
                    .isEqualTo(view.potCents()).isEqualTo(505);

            PokerTournament.reopen(session);
            assertThat(session.getEliminations()).containsExactly(4L, 5L, 3L);
            assertThat(session.getEntries()).extracting(Entry::place).containsOnlyNulls();
        }
    }

    @Test
    void droppingTheStacksKeepsThePlacesAlreadyCorrected() {
        var session = tiedDeal();
        var day = java.time.LocalDate.of(2026, 11, 7);
        List<ResultEdit> corrected = List.of(placed(3, 200, 1), placed(1, 150, 2), placed(2, 150, 2),
                placed(4, 0, 4), placed(5, 0, 5));
        PokerTournament.editResults(session, new EditResults(day, 0L, corrected));
        PokerTournament.editResults(session, new EditResults(day, 0L, corrected, null, null, null, true));
        var view = PokerTournament.view(session, 1000);
        assertThat(view.results()).extracting(Result::playerId).containsExactly(3L, 1L, 2L, 4L, 5L);
        assertThat(view.results()).extracting(Result::place).containsExactly(1, 2, 2, 4, 5);
        assertThat(view.results()).extracting(Result::finalChips).containsOnlyNulls();
    }

    @Test
    void aTieCanBeBrokenByHandAndTheDealStillComesBackAlive() {
        var session = tiedDeal();
        var day = java.time.LocalDate.of(2026, 11, 7);
        PokerTournament.editResults(session, new EditResults(day, 0L, List.of(placed(2, 300, 1),
                placed(1, 100, 2), placed(3, 105, 3), placed(4, 0, 4), placed(5, 0, 5))));
        assertThat(PokerTournament.view(session, 1000).results()).extracting(Result::place)
                .containsExactly(1, 2, 3, 4, 5);
        assertThatThrownBy(() -> PokerTournament.editResults(session, new EditResults(day, 0L, List.of(
                placed(2, 300, 1), placed(1, 100, 3), placed(3, 105, 3), placed(4, 0, 4), placed(5, 0, 5)))))
                .isInstanceOf(BusinessException.class);
        PokerTournament.reopen(session);
        assertThat(session.getEliminations()).containsExactly(5L, 4L, 3L);
    }

    @Test
    void correctingTheWinnerAlsoChangesWhoIsLeftWhenReopening() {
        var session = activeSession();
        session.setEliminations(List.of(3L, 2L));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), 1000);
        PokerTournament.editResults(session, new EditResults(java.time.LocalDate.of(2026, 11, 7), 0L, List.of(
                new ResultEdit(2, 0, 0), new ResultEdit(1, 0, 0), new ResultEdit(3, 0, 0))));
        assertThat(PokerTournament.view(session, 1000).results()).extracting(Result::prizeCents)
                .containsExactly(213L, 90L, 0L);
        PokerTournament.reopen(session);
        assertThat(session.getEliminations()).containsExactly(3L, 1L);
    }

    private PokerSession activeSession() {
        var session = new PokerSession();
        session.setId(1L);
        session.setStartedAt(1L);
        session.setSettings(new Settings(101, 100, null, null,
                List.of(70, 30), List.of(new BlindLevel(10, 1, 2, 0))));
        session.setEntries(List.of(new Entry(1, "Ana", 0, 0),
                new Entry(2, "Luis", 0, 0), new Entry(3, "Paz", 0, 0)));
        session.setEliminations(List.of(3L));
        session.setBlindClock(new BlindClock(0, 600001L, 600000));
        return session;
    }

    @Test
    void clockAdvancesAcrossBreaksEvenWithNoClientConnected() {
        var levels = List.of(new BlindLevel(1, 25, 50, 0), new BlindLevel(2, 0, 0, 0),
                new BlindLevel(1, 50, 100, 10));
        var started = new BlindClock(0, 60_000L, 60_000L);
        assertThat(PokerTournament.clockAt(started, levels, 60_000)).isEqualTo(new BlindClock(1, 180_000L, 120_000));
        assertThat(PokerTournament.clockAt(started, levels, 181_000)).isEqualTo(new BlindClock(2, 240_000L, 59_000));
        assertThat(PokerTournament.clockAt(started, levels, 250_000)).isEqualTo(new BlindClock(2, null, 0));
        var paused = new BlindClock(1, null, 1000);
        assertThat(PokerTournament.clockAt(paused, levels, 250_000)).isEqualTo(paused);
    }

    @Test
    void allCentsArePaidEvenWhenPercentagesRoundDown() {
        assertThat(PokerTournament.prizes(8027, List.of(60, 30, 10))).containsExactly(4817L, 2408L, 802L);
    }

    @Test
    void placesGoByPlayersAndMoveOneWithThePot() {
        assertThat(PokerTournament.placesByEntries(8, 8000, 1000)).isEqualTo(2);
        assertThat(PokerTournament.placesByEntries(9, 9000, 1000)).isEqualTo(3);
        assertThat(PokerTournament.placesByEntries(18, 18000, 1000)).isEqualTo(4);
        assertThat(PokerTournament.placesByEntries(27, 27000, 1000)).isEqualTo(5);
        // Muchas recompras: uno más, nunca más de un tercio de la mesa.
        assertThat(PokerTournament.placesByEntries(9, 22000, 1000)).isEqualTo(3);
        assertThat(PokerTournament.placesByEntries(12, 34000, 1000)).isEqualTo(4);
        assertThat(PokerTournament.placesByEntries(6, 24000, 1000)).isEqualTo(2);
        // Bote pequeño: uno menos si el último no llega a 1,5 entradas.
        assertThat(PokerTournament.placesByEntries(3, 303, 101)).isEqualTo(1);
        assertThat(PokerTournament.placesByEntries(2, 2000, 1000)).isEqualTo(1);
        assertThat(PokerTournament.placesByEntries(12, 0, 0)).isEqualTo(3);
    }

    @Test
    void prizesStepUpByFortyFivePercentAndRoundToTheNearestNote() {
        double[] shares = PokerTournament.sharesByEntries(3);
        assertThat(shares[0] / shares[1]).isCloseTo(1.45, org.assertj.core.data.Offset.offset(1e-9));
        assertThat(shares[1] / shares[2]).isCloseTo(1.45, org.assertj.core.data.Offset.offset(1e-9));
        // 60,04 / 41,41 / 28,56 € → 60 / 40 / 30.
        assertThat(PokerTournament.prizesByEntries(13000, 3, 1000)).containsExactly(6000L, 4000L, 3000L);
        // 42 / 29 / 20 redondeados a 1 € se pasarían del bote: baja el que menos subió.
        assertThat(PokerTournament.prizesByEntries(9000, 3, 100)).containsExactly(4200L, 2900L, 1900L);
        // Justo en la mitad, hacia abajo: lo que no se reparte queda como sobrante.
        assertThat(PokerTournament.prizesByEntries(2000, 1, 1500)).containsExactly(1500L);
        assertThat(PokerTournament.pointsByEntries(15, 3)).containsExactly(700L, 500L, 300L);
    }

    @Test
    void theWinnerNeverTiesWithTheRunnerUpExceptInTournamentsAlreadyClosed() {
        assertThat(PokerTournament.pointsByEntries(4, 2)).containsExactly(300L, 100L);
        for (int players = 3; players <= 60; players++) {
            int places = PokerTournament.placesByEntries(players, players * 1000L, 1000);
            var points = PokerTournament.pointsByEntries(players, places);
            assertThat(points.stream().mapToLong(Long::longValue).sum()).isEqualTo(players * 100L);
            if (places > 1) assertThat(points.get(0)).isGreaterThan(points.get(1));
        }

        var settings = new Settings(1000, 100, null, null, List.of(60, 40),
                List.of(new BlindLevel(10, 1, 2, 0)), null, null, 100, null, true);
        var entries = List.of(new Entry(1, "Ana", 0, 0), new Entry(2, "Luis", 0, 0),
                new Entry(3, "Paz", 0, 0), new Entry(4, "Eva", 0, 0));
        long since = PokerTournament.WINNER_AHEAD_SINCE;
        assertThat(PokerTournament.points(settings, entries, since - 1)).containsExactly(200L, 200L);
        assertThat(PokerTournament.points(settings, entries, since)).containsExactly(300L, 100L);
        assertThat(PokerTournament.points(settings, entries, null)).containsExactly(300L, 100L);
    }

    @Test
    void prizesByEntriesGiveAPointForPlayingAndOnePerEntryToThoseWhoCash() {
        var session = new PokerSession();
        session.setId(1L);
        session.setStartedAt(1L);
        session.setSettings(new Settings(400, 100, new Extra(400, 100, null, 1), null, List.of(70, 30),
                List.of(new BlindLevel(10, 1, 2, 0)), null, null, 100, null, true));
        session.setEntries(List.of(new Entry(1, "Ana", 0, 0), new Entry(2, "Luis", 1, 0),
                new Entry(3, "Paz", 1, 0), new Entry(4, "Eva", 0, 0)));
        session.setEliminations(List.of(4L, 3L, 2L));
        session.setBlindClock(new BlindClock(0, 600001L, 600000));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), 1000);

        var view = PokerTournament.view(session, 1000);
        assertThat(view.prizes()).containsExactly(1400L, 1000L);
        assertThat(view.leftoverCents()).isZero();
        assertThat(view.results()).extracting(Result::points).containsExactly(
                new BigDecimal("5.00"), new BigDecimal("3.00"), new BigDecimal("1.00"), new BigDecimal("1.00"));
    }

    @Test
    void recalculatingOldPointsKeepsTheMoneyAndMarksTheTournament() {
        var session = activeSession();
        session.setEliminations(List.of(3L, 2L));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), 1000);
        assertThat(PokerTournament.view(session, 1000).results()).extracting(Result::points)
                .containsExactly(new BigDecimal("5.00"), new BigDecimal("4.00"), BigDecimal.ZERO.setScale(2));

        PokerTournament.recalculatePoints(session, 2000);
        var view = PokerTournament.view(session, 2000);
        assertThat(session.getSettings().byEntries()).isTrue();
        assertThat(view.results()).extracting(Result::prizeCents).containsExactly(213L, 90L, 0L);
        assertThat(view.results()).extracting(Result::points).containsExactly(
                new BigDecimal("4.00"), new BigDecimal("1.00"), new BigDecimal("1.00"));
    }

    @Test
    void choosingTheSplitByHandStopsSplittingByEntries() {
        var settings = new Settings(400, 100, null, null, List.of(70, 30),
                List.of(new BlindLevel(10, 1, 2, 0)), null, null, 100, null, true);
        assertThat(settings.withPrizes(List.of(100), null).byEntries()).isFalse();
        assertThat(settings.withCosts(500, null, null).byEntries()).isTrue();
    }

    /** Cuatro jugadores a 10 €, con recompra y add-on de 10 €, repartiendo como diga {@code byEntries}. */
    private static PokerSession tenEuroTable(Boolean byEntries) {
        var extra = new Extra(1000, 100, null, 1);
        var session = new PokerSession();
        session.setId(1L);
        session.setStartedAt(1L);
        session.setSettings(new Settings(1000, 100, extra, extra, List.of(60, 40),
                List.of(new BlindLevel(10, 1, 2, 0)), null, null, 100, null, byEntries));
        session.setEntries(List.of(new Entry(1, "Ana", 1, 0), new Entry(2, "Luis", 0, 1),
                new Entry(3, "Paz", 0, 0), new Entry(4, "Eva", 0, 0)));
        session.setBlindClock(new BlindClock(0, 600001L, 600000));
        return session;
    }

    private static void assertMoneyAddsUp(PokerSession session) {
        var view = PokerTournament.view(session, 1000);
        assertThat(view.results().stream().mapToLong(Result::prizeCents).sum() + view.leftoverCents())
                .isEqualTo(view.potCents());
        assertThat(view.leftoverCents()).isNotNegative();
    }

    @Test
    void undoingARebuyOrAnAddOnDropsFixedPrizesThatNoLongerFit() {
        for (var undo : List.of(new Command(Action.UNDO_REBUY, 0L, 1L), new Command(Action.UNDO_ADD_ON, 0L, 2L))) {
            var session = tenEuroTable(null);
            PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, null,
                    List.of(4000L, 2000L)), 1000);
            PokerTournament.apply(session, undo, 1000);
            assertThat(session.getSettings().prizeAmounts()).isNull();
            assertThat(PokerTournament.view(session, 1000).prizes()).containsExactly(3000L, 2000L);
            session.setEliminations(List.of(4L, 3L, 2L));
            PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), 1000);
            assertMoneyAddsUp(session);
        }
        var fits = tenEuroTable(null);
        PokerTournament.apply(fits, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(3000L, 2000L)), 1000);
        PokerTournament.apply(fits, new Command(Action.UNDO_REBUY, 0L, 1L), 1000);
        assertThat(fits.getSettings().prizeAmounts()).containsExactly(3000L, 2000L);
    }

    @Test
    void reopeningDropsFixedPrizesThatNoLongerFit() {
        var session = tenEuroTable(null);
        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(4000L, 2000L)), 1000);
        session.setEliminations(List.of(4L, 3L, 2L));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), 1000);
        session.setEntries(session.getEntries().stream().map(entry -> entry.withExtras(0, 0)).toList());
        PokerTournament.reopen(session);
        assertThat(session.getSettings().prizeAmounts()).isNull();
    }

    @Test
    void changingTheMoneyOfATournamentByEntriesKeepsItsPoints() {
        var before = tenEuroTable(true);
        before.setEliminations(List.of(4L, 3L, 2L));
        PokerTournament.apply(before, new Command(Action.CLOSE, 0L, null), 1000);
        var points = PokerTournament.view(before, 1000).results().stream().map(Result::points).toList();
        assertThat(points).containsExactly(new BigDecimal("5.00"), new BigDecimal("3.00"),
                new BigDecimal("1.00"), new BigDecimal("1.00"));

        for (var prizes : List.of(new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(4000L, 1500L)),
                new Command(Action.SET_PRIZES, 0L, null, null, List.of(50, 30, 20)),
                new Command(Action.SET_PRIZES, 0L, null, null, List.of(100)))) {
            var session = tenEuroTable(true);
            PokerTournament.apply(session, prizes, 1000);
            // Otro cambio después tampoco los pierde.
            PokerTournament.apply(session, prizes, 1000);
            assertThat(PokerTournament.view(session, 1000).placePoints()).containsExactly(4, 2);
            session.setEliminations(List.of(4L, 3L, 2L));
            PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), 1000);
            assertThat(PokerTournament.view(session, 1000).results()).extracting(Result::points)
                    .containsExactlyElementsOf(points);
            assertMoneyAddsUp(session);
        }
    }

    @Test
    void theLeftoverOfATournamentByEntriesNeverGoesToTheWinner() {
        var session = tenEuroTable(true);
        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(3500L, 2300L)), 1000);
        assertThat(PokerTournament.view(session, 1000).prizes()).containsExactly(3500L, 2300L);
        session.setEliminations(List.of(4L, 3L, 2L));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), 1000);
        assertThat(PokerTournament.view(session, 1000).leftoverCents()).isEqualTo(200);
        assertMoneyAddsUp(session);
    }

    @Test
    void fixedPrizesThatNoLongerFitGoBackToTheSplitByEntries() {
        var session = tenEuroTable(true);
        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(4000L, 2000L)), 1000);
        PokerTournament.apply(session, new Command(Action.UNDO_REBUY, 0L, 1L), 1000);
        assertThat(session.getSettings().byEntries()).isTrue();
        assertThat(session.getSettings().prizeAmounts()).isNull();
        assertThat(PokerTournament.view(session, 1000).prizes().stream().mapToLong(Long::longValue).sum())
                .isLessThanOrEqualTo(5000L);
    }

    @Test
    void goingBackToTheSplitByEntriesForgetsTheFixedPrizes() {
        var session = tenEuroTable(true);
        var byEntries = PokerTournament.view(session, 1000).prizes();
        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(4000L, 2000L)), 1000);
        // El formulario de reglas reenvía las cantidades con el interruptor ya puesto.
        PokerTournament.editLive(session, session.getSettings().withPrizesByEntries(), 1000);
        assertThat(session.getSettings().prizeAmounts()).isNull();
        assertThat(PokerTournament.view(session, 1000).prizes()).isEqualTo(byEntries);

        // Si ya se guardó con las dos cosas, quitar una recompra tampoco lo pasa a porcentajes.
        session.setSettings(session.getSettings().withPrizes(List.of(100), List.of(4000L, 2000L)).withPrizesByEntries());
        PokerTournament.apply(session, new Command(Action.UNDO_REBUY, 0L, 1L), 1000);
        assertThat(session.getSettings().byEntries()).isTrue();
    }

    @Test
    void tournamentsAlreadyChangedByHandKeepTheirPointsAndMoney() {
        // Guardado antes de recordar que venía según entradas: ni la escala ni el sobrante cambian.
        var session = tenEuroTable(null);
        session.setSettings(session.getSettings().withPrizes(List.of(60, 40), List.of(3000L, 2000L)));
        session.setEliminations(List.of(4L, 3L, 2L));
        session.setClosedAt(1000L);
        var view = PokerTournament.view(session, 1000);
        assertThat(view.settings().pointsByEntries()).isNull();
        assertThat(view.results()).extracting(Result::prizeCents).containsExactly(4000L, 2000L, 0L, 0L);
        assertThat(view.results()).extracting(Result::points).containsExactly(new BigDecimal("5.00"),
                new BigDecimal("4.00"), new BigDecimal("0.00"), new BigDecimal("0.00"));
    }

    /** Bote de 60 € con 30 € y 20 € fijos: sobran 10 €. */
    private static PokerSession fixedTable(long closedAt) {
        var session = tenEuroTable(null);
        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(3000L, 2000L)), 1000);
        session.setEliminations(List.of(4L, 3L, 2L));
        PokerTournament.apply(session, new Command(Action.CLOSE, 0L, null), closedAt);
        return session;
    }

    @Test
    void theLeftoverOfFixedPrizesStaysApartFromTheTableToTheHistory() {
        var live = tenEuroTable(null);
        PokerTournament.apply(live, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(3000L, 2000L)), 1000);
        assertThat(PokerTournament.view(live, 1000).prizes()).containsExactly(3000L, 2000L);

        var closed = PokerTournament.view(fixedTable(PokerTournament.LEFTOVER_APART_SINCE), 1000);
        assertThat(closed.results()).extracting(Result::prizeCents).containsExactly(3000L, 2000L, 0L, 0L);
        assertThat(closed.leftoverCents()).isEqualTo(1000);
    }

    @Test
    void tournamentsClosedBeforeTheRuleKeepEveryCent() {
        var session = fixedTable(PokerTournament.LEFTOVER_APART_SINCE - 1);
        var before = PokerTournament.view(session, 1000);
        assertThat(before.results()).extracting(Result::prizeCents).containsExactly(4000L, 2000L, 0L, 0L);
        assertThat(before.leftoverCents()).isZero();

        // Corregir solo la fecha tampoco mueve el dinero.
        PokerTournament.editResults(session, new EditResults(java.time.LocalDate.of(2026, 12, 1), 0L,
                List.of(new ResultEdit(1, 1, 0), new ResultEdit(2, 0, 1), new ResultEdit(3, 0, 0),
                        new ResultEdit(4, 0, 0))));
        assertThat(PokerTournament.view(session, 1000).results()).extracting(Result::prizeCents)
                .containsExactly(4000L, 2000L, 0L, 0L);
    }

    @Test
    void aRebuyNotedAndUndoneLeavesFixedPrizesAlone() {
        var session = tenEuroTable(null);
        PokerTournament.apply(session, new Command(Action.SET_PRIZES, 0L, null, null, null, List.of(4000L, 2000L)), 1000);
        PokerTournament.apply(session, new Command(Action.REBUY, 0L, 3L), 1000);
        var more = PokerTournament.view(session, 1000);
        assertThat(more.potCents()).isEqualTo(7000);
        assertThat(more.prizes()).containsExactly(4000L, 2000L);
        PokerTournament.apply(session, new Command(Action.UNDO_REBUY, 0L, 3L), 1000);
        assertThat(PokerTournament.view(session, 1000).prizes()).containsExactly(4000L, 2000L);
        assertThat(session.getSettings().prizeAmounts()).containsExactly(4000L, 2000L);
    }
}
