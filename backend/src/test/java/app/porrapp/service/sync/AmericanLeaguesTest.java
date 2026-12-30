package app.porrapp.service.sync;

import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.ShortTournament;
import app.porrapp.model.Team;
import app.porrapp.service.tournament.InferredMatchdays;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Jornadas y eliminatorias de las ligas de América con sus calendarios reales de 2026 (con sus aplazados) y los de 2027
 * publicados. Cada país nombra sus fases de una forma.
 */
class AmericanLeaguesTest {

    /** Partidos por «liga torneo», ya con su ronda. */
    private static final Map<String, List<Match>> TOURNAMENTS = new TreeMap<>();

    @BeforeAll
    static void load() throws Exception {
        Map<String, Team> teams = new HashMap<>();
        try (var input = AmericanLeaguesTest.class.getResourceAsStream("/espn/american-leagues.txt")) {
            String[] phase = {};
            long id = 1;
            for (String line : new String(Objects.requireNonNull(input).readAllBytes(), StandardCharsets.UTF_8).lines().toList()) {
                String[] part = line.split(" ");
                if (line.startsWith("#")) {
                    phase = part;
                    continue;
                }
                Instant date = Instant.parse(part[0] + ":00Z");
                ShortTournament tournament = ShortTournament.ofEvent(phase[3], Integer.parseInt(phase[2]), date);
                TOURNAMENTS.computeIfAbsent(phase[1] + " " + (tournament != null ? tournament.label() : phase[2]),
                        key -> new ArrayList<>()).add(Match.builder().id(id++).matchDate(date)
                        .homeTeam(teams.computeIfAbsent(part[1], AmericanLeaguesTest::team))
                        .awayTeam(teams.computeIfAbsent(part[2], AmericanLeaguesTest::team))
                        .status(part.length > 3 ? MatchStatusNormalized.POSTPONED : MatchStatusNormalized.SCHEDULED)
                        .round(EventRounds.fromSlug(phase[3])).build());
            }
        }
    }

    private static Team team(String id) {
        return Team.builder().id(Long.valueOf(id)).name(id).build();
    }

    @ParameterizedTest(name = "{0}: {1} jornadas de {2}")
    @DisplayName("Cada torneo tiene sus jornadas, y un aplazado no añade ninguna")
    @CsvSource({
            "arg.1 Apertura 2026, 16, 15", "arg.1 Clausura 2026, 16, 15", "arg.1 Apertura 2027, 15, 15",
            "bra.1 2027, 38, 10", "chi.1 2026, 30, 8",
            "crc.1 Apertura 2026, 18, 5", "crc.1 Clausura 2027, 18, 5",
            "gua.1 Apertura 2026, 22, 6", "gua.1 Clausura 2027, 22, 6",
            "hon.1 Clausura 2026, 22, 5", "hon.1 Apertura 2026, 16, 6",
            "par.1 Apertura 2026, 22, 6", "par.1 Clausura 2026, 22, 6",
            "uru.1 Apertura 2026, 15, 8", "uru.1 Intermedio 2026, 7, 8", "uru.1 Clausura 2026, 15, 8",
            "ven.1 Apertura 2026, 13, 7",
            // Calendarios por partes: de momento, una jornada.
            "col.1 Apertura 2027, 1, 10", "uru.1 Inicial 2027, 1, 8", "hon.1 Clausura 2027, 1, 6"})
    void matchdays(String tournament, int matchdays, long matches) {
        Map<Integer, Long> perMatchday = InferredMatchdays.of(TOURNAMENTS.get(tournament)).values().stream()
                .collect(Collectors.groupingBy(Function.identity(), Collectors.counting()));

        assertThat(perMatchday).hasSize(matchdays);
        assertThat(perMatchday.values()).containsOnly(matches);
    }

    @ParameterizedTest(name = "{0}: {1}")
    @DisplayName("Los cuadrangulares se juegan por fechas, aunque lleguen como semifinales; unas semifinales, no")
    @CsvSource({
            "col.1 2026, Cuadrangulares, 4", "ven.1 Apertura 2026, Cuadrangulares, 4",
            "ven.1 Clausura 2026, Cuadrangulares, 4", "hon.1 Clausura 2026, Triangulares, 2"})
    void groupPhases(String tournament, String name, long matches) {
        Map<String, Long> dates = InferredMatchdays.groupPhases(TOURNAMENTS.get(tournament)).values().stream()
                .collect(Collectors.groupingBy(Function.identity(), TreeMap::new, Collectors.counting()));

        assertThat(dates).hasSize(6).containsKeys(name + " · Fecha 1", name + " · Fecha 6");
        assertThat(dates.values()).containsOnly(matches);
    }

    @Test
    @DisplayName("Unas semifinales a doble partido siguen siendo semifinales")
    void realSemifinalsStay() {
        for (String tournament : List.of("arg.1 Apertura 2026", "col.1 Apertura 2026", "crc.1 Apertura 2026",
                "gua.1 Apertura 2026", "uru.1 2026")) {
            assertThat(TOURNAMENTS.get(tournament)).anyMatch(match -> "sf".equals(match.getRound()));
            assertThat(InferredMatchdays.groupPhases(TOURNAMENTS.get(tournament))).isEmpty();
        }
    }

    @ParameterizedTest(name = "{0} es {1}")
    @DisplayName("Cada forma de nombrar una eliminatoria da su ronda, y las de la fase regular ninguna")
    @CsvSource(nullValues = "-", value = {
            "torneo-clausura-2022-23, -", "torneo-apertura-2027, -", "apertura, -", "torneo-inicial, -",
            "2027-brasileiro-serie-a, -", "regular-season, -", "final-stage, -",
            "clausura---playoff-semifinals, sf", "apertura---playoff-finals, final", "apertura---grand-finals, grandfinal",
            "apertura-playoffs--quarterfinals, qf", "clausura-playoffs---final, final",
            "torneo-clausura---quarterfinals, qf", "apertura--semifinals, sf", "intermedio-final, final",
            "apertura---semifinal-qualifiers, playoff", "clausura-playoffs---relegation, playoff",
            "championship-playoff-semifinal, sf", "championship-playoff-finals, final",
            "playoff-semifinals---1st-stage, sf", "playoff-finals---2nd-stage, final", "playoffs---first-round, playoff",
            "playoffs---finals, final", "2024-ligapro-ecuador---finals, final", "finals, final", "grand-final, grandfinal",
            "round-one, round1"})
    void phases(String slug, String round) {
        assertThat(EventRounds.fromSlug(slug)).isEqualTo(round);
    }
}
