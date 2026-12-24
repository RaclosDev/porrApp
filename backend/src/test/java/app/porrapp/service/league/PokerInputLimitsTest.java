package app.porrapp.service.league;

import app.porrapp.dto.PokerDTO.*;
import app.porrapp.dto.ScoreTrackerPlayerRequest;
import app.porrapp.exception.BusinessException;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import java.math.BigDecimal;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** Lo que entra por la API de póker: vacío, cero, negativo y justo en el tope o un paso más allá. */
class PokerInputLimitsTest {
    private static final Validator VALIDATOR = Validation.buildDefaultValidatorFactory().getValidator();
    private static final BlindLevel LEVEL = new BlindLevel(15, 25, 50, 0);

    static Stream<Arguments> inputs() {
        return Stream.of(
                Arguments.of("liga sin nombre", new CreateLeague("  ", UUID.randomUUID()), false),
                Arguments.of("liga de 60 letras", new CreateLeague("ñ".repeat(60), UUID.randomUUID()), true),
                Arguments.of("liga de 61 letras", new CreateLeague("ñ".repeat(61), UUID.randomUUID()), false),
                Arguments.of("invitado en blanco", new ScoreTrackerPlayerRequest(" "), false),
                Arguments.of("invitado de 41 letras", new ScoreTrackerPlayerRequest("a".repeat(41)), false),
                Arguments.of("invitado con emoji y comillas", new ScoreTrackerPlayerRequest("O'Neill <b> 🃏"), true),
                Arguments.of("entrada gratis", settings(0, null, List.of(100)), true),
                Arguments.of("entrada negativa", settings(-1, null, List.of(100)), false),
                Arguments.of("entrada en el tope", settings(1_000_000, null, List.of(100)), true),
                Arguments.of("entrada por encima", settings(1_000_001, null, List.of(100)), false),
                Arguments.of("recompra con límite cero", settings(0, new Extra(0, 1, 0, 1), List.of(100)), false),
                Arguments.of("recompra sin límite", settings(0, new Extra(0, 1, null, 1), List.of(100)), true),
                Arguments.of("premio del 0 %", settings(0, null, List.of(100, 0)), false),
                Arguments.of("veinte premios", settings(0, null, Collections.nCopies(20, 5)), true),
                Arguments.of("veintiún premios", settings(0, null, Collections.nCopies(21, 4)), false),
                Arguments.of("premio de 0 € al cerrar", new Payout(1, 0, BigDecimal.ZERO), true),
                Arguments.of("premio negativo al cerrar", new Payout(1, -1, BigDecimal.ZERO), false),
                Arguments.of("premio en el tope", new Payout(1, 1_000_000_000L, new BigDecimal("1000")), true),
                Arguments.of("premio por encima", new Payout(1, 1_000_000_001L, BigDecimal.ZERO), false),
                Arguments.of("puntos con dos decimales", new Payout(1, 0, new BigDecimal("2.25")), true),
                Arguments.of("puntos con tres decimales", new Payout(1, 0, new BigDecimal("2.255")), false),
                Arguments.of("puntos negativos", new Payout(1, 0, new BigDecimal("-1")), false),
                Arguments.of("99 recompras", Command.setExtras(0L, 1L, 99, 0), true),
                Arguments.of("100 recompras", Command.setExtras(0L, 1L, 100, 0), false),
                Arguments.of("recompras negativas", Command.setExtras(0L, 1L, -1, 0), false),
                Arguments.of("fichas negativas", new FinalStack(1, -1), false),
                Arguments.of("orden sin revisión", new Command(Action.REBUY, null, 1L), false));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("inputs")
    void acceptsOrRejects(String which, Object input, boolean valid) {
        assertThat(VALIDATOR.validate(input).isEmpty()).isEqualTo(valid);
    }

    static Stream<Arguments> structures() {
        var rest = new BlindLevel(10, 0, 0, 0);
        return Stream.of(
                Arguments.of("suma 100", List.of(60, 40), List.of(LEVEL), 1, true),
                Arguments.of("suma 99", List.of(60, 39), List.of(LEVEL), 1, false),
                Arguments.of("suma 101", List.of(60, 41), List.of(LEVEL), 1, false),
                Arguments.of("empieza en descanso", List.of(100), List.of(rest, LEVEL), 1, false),
                Arguments.of("acaba en descanso", List.of(100), List.of(LEVEL, rest), 1, false),
                Arguments.of("descanso en medio", List.of(100), List.of(LEVEL, rest, LEVEL), 3, true),
                Arguments.of("ciega pequeña igual que la grande", List.of(100), List.of(new BlindLevel(5, 50, 50, 0)), 1, false),
                Arguments.of("descanso con ante", List.of(100), List.of(LEVEL, new BlindLevel(5, 0, 0, 5), LEVEL), 1, false),
                Arguments.of("recompras más allá del último nivel", List.of(100), List.of(LEVEL), 2, false));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("structures")
    void theStructureMakesSense(String which, List<Integer> shares, List<BlindLevel> levels, int through, boolean valid) {
        var settings = new Settings(1000, 10000, new Extra(500, 5000, null, through), null, shares, levels);
        boolean accepted;
        try {
            PokerTournament.validate(settings);
            accepted = true;
        } catch (BusinessException rejected) {
            accepted = false;
        }
        assertThat(accepted).isEqualTo(valid);
    }

    private static Settings settings(int buyIn, Extra rebuy, List<Integer> shares) {
        return new Settings(buyIn, 10000, rebuy, null, shares, List.of(LEVEL));
    }
}
