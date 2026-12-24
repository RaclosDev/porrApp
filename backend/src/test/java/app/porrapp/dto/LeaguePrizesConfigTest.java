package app.porrapp.dto;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class LeaguePrizesConfigTest {

    private static final Validator VALIDATOR = Validation.buildDefaultValidatorFactory().getValidator();

    @ParameterizedTest(name = "cuota {0}, cada {1}, {2} % por jornada, reparto {3}: {4}")
    @DisplayName("Los límites de los premios valen igual para los ajustes y para lo que valía en los pagos anteriores")
    @CsvSource({
            "1, 1, 100, 100, true", "1000000, 100, 0, 60 30 10, true", "500, , 50, 34 33 33, true",
            "500, 5, 100, 10 10 10 10 10 10 10 10 10 10, true",
            "0, 5, 100, 100, false", "-500, 5, 100, 100, false", "1000001, 5, 100, 100, false", ", 5, 100, 100, false",
            "500, 0, 100, 100, false", "500, -1, 100, 100, false", "500, 101, 100, 100, false",
            "500, 5, -1, 100, false", "500, 5, 101, 100, false", "500, 5, , 100, false",
            "500, 5, 100, 60 30, false", "500, 5, 100, 60 50, false", "500, 5, 100, 100 0, false",
            "500, 5, 100, 150 -50, false", "500, 5, 100, 10 10 10 10 10 10 10 10 10 5 5, false"})
    void limits(Integer fee, Integer rounds, Integer percent, String shares, boolean valid) {
        List<Integer> split = Arrays.stream(shares.split(" ")).map(Integer::valueOf).toList();
        assertThat(isValid(new LeaguePrizesConfig(fee, rounds, null, null, percent, split, null, null))).isEqualTo(valid);
        var before = new LeaguePrizesConfig.PaidTerms(null, "Jornada 5", fee, rounds, percent, split);
        assertThat(isValid(new LeaguePrizesConfig(500, 5, null, null, 100, List.of(100), null, List.of(before))))
                .isEqualTo(valid);
    }

    @ParameterizedTest
    @CsvSource({"u7, true", "p7, true", "7, false", "x7, false", "u, false", "u-7, false", "'', false"})
    void playerKeys(String key, boolean valid) {
        assertThat(isValid(new LeaguePrizesConfig(500, 5, null, null, 100, List.of(100),
                Map.of("Jornada 1", List.of(key)), null))).isEqualTo(valid);
    }

    @Test
    @DisplayName("Un nombre de jornada raro vuelve igual, y unos premios guardados antes de tener estos datos se leen")
    void survivesTheRoundTrip() {
        ObjectMapper mapper = JsonMapper.builder().build();
        String round = "Semana del 2 nov · «Ñandú» \"A\"/1";
        var config = new LeaguePrizesConfig(1, null, round, round, 33, List.of(1, 99), Map.of(round, List.of("u1")), List.of());
        assertThat(mapper.readValue(mapper.writeValueAsString(config), LeaguePrizesConfig.class)).isEqualTo(config);
        assertThat(mapper.readValue("{\"feeCents\":500,\"roundPercent\":100,\"shares\":[100]}", LeaguePrizesConfig.class))
                .isEqualTo(new LeaguePrizesConfig(500, null, null, null, 100, List.of(100), Map.of(), null));
    }

    private static boolean isValid(LeaguePrizesConfig config) {
        return VALIDATOR.validate(config).isEmpty();
    }
}
