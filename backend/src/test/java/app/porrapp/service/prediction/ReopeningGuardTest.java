package app.porrapp.service.prediction;

import app.porrapp.model.PredictionLockMode;
import app.porrapp.service.prediction.CustomLockService.LockState;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ReopeningGuardTest {
    private static LockState bracket(boolean fullyLocked, List<List<Boolean>> picks) {
        return new LockState(PredictionLockMode.PER_MATCH, 0, null, List.of(), picks, true, fullyLocked, null);
    }

    @Test
    void removingATieFromAClosedBracketReopensNothing() {
        LockState before = bracket(true, List.of(List.of(true, true), List.of(true)));

        assertFalse(ReopeningGuard.reopened(before, bracket(true, List.of(List.of(true)))));
    }

    @Test
    void aClosedPickThatOpensAgainCounts() {
        LockState before = bracket(false, List.of(List.of(true, false), List.of(false)));

        assertTrue(ReopeningGuard.reopened(before, bracket(false, List.of(List.of(false, false), List.of(false)))));
        assertTrue(ReopeningGuard.reopened(bracket(true, List.of(List.of(true))), bracket(false, List.of(List.of(false)))));
        assertFalse(ReopeningGuard.reopened(before, before));
    }
}
