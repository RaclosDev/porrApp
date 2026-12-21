package app.porrapp.service.sync;

import app.porrapp.model.Match;
import app.porrapp.model.Team;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class KnockoutQualifiersTest {
    private static final Instant START = Instant.parse("2026-12-03T02:00:00Z");

    private final Team guadalajara = team(1, "Guadalajara");
    private final Team monterrey = team(2, "Monterrey");
    private final Team cruzAzul = team(3, "Cruz Azul");
    private final Team toluca = team(4, "Toluca");
    private long ids = 100;

    @Test
    @DisplayName("El que juega la ronda siguiente pasa el cruce que acabó sin ganador")
    void theTeamInTheNextRoundQualifies() {
        Match firstLeg = match("sf", monterrey, guadalajara, 0, true);
        Match secondLeg = match("sf", guadalajara, monterrey, 4, true);
        Match finalLeg = match("final", cruzAzul, guadalajara, 8, false);

        Map<Match, Team> qualifiers = KnockoutQualifiers.infer(List.of(firstLeg, secondLeg, finalLeg));

        assertEquals(Map.of(secondLeg, guadalajara), qualifiers, "se marca en la vuelta, la que decide");
    }

    @Test
    @DisplayName("Un cruce con ganador, sin terminar o sin nadie en la ronda siguiente no se toca")
    void leavesResolvedUnfinishedOrUnknownTiesAlone() {
        Match resolved = match("sf", guadalajara, monterrey, 4, true);
        resolved.setWinnerTeam(monterrey);
        Match unfinished = match("sf", cruzAzul, toluca, 4, false);
        Match finalLeg = match("final", guadalajara, toluca, 8, false);

        assertTrue(KnockoutQualifiers.infer(List.of(resolved, unfinished, finalLeg)).isEmpty());
        assertTrue(KnockoutQualifiers.infer(List.of(match("qf", guadalajara, monterrey, 0, true))).isEmpty());
    }

    @Test
    @DisplayName("El tercer puesto no cuenta: lo juegan los dos que caen")
    void theThirdPlaceMatchIsNotTheNextRound() {
        Match semi = match("sf", guadalajara, monterrey, 0, true);
        Match third = match("third", monterrey, cruzAzul, 5, false);

        assertTrue(KnockoutQualifiers.infer(List.of(semi, third)).isEmpty());
    }

    @Test
    @DisplayName("Si los dos aparecen después, no se deduce nada")
    void bothTeamsLaterIsAmbiguous() {
        Match semi = match("sf", guadalajara, monterrey, 0, true);
        Match finalLeg = match("final", guadalajara, monterrey, 8, false);

        assertTrue(KnockoutQualifiers.infer(List.of(semi, finalLeg)).isEmpty());
    }

    @Test
    @DisplayName("Los cuartos del torneo siguiente no resuelven los del anterior")
    void anotherTournamentIsNotTheNextRound() {
        Match apertura = match("qf", guadalajara, monterrey, 0, true);
        Match clausuraSemi = match("sf", guadalajara, cruzAzul, 160, false);

        assertTrue(KnockoutQualifiers.infer(List.of(apertura, clausuraSemi)).isEmpty());
    }

    @Test
    @DisplayName("El mismo cruce en otro torneo es otro cruce")
    void theSamePairingMonthsLaterIsAnotherTie() {
        Match apertura = match("qf", guadalajara, monterrey, 0, true);
        apertura.setWinnerTeam(guadalajara);
        Match clausura = match("qf", monterrey, guadalajara, 160, true);
        Match clausuraSemi = match("sf", monterrey, toluca, 165, false);

        assertEquals(Map.of(clausura, monterrey),
                KnockoutQualifiers.infer(List.of(apertura, clausura, clausuraSemi)));
    }

    private Match match(String round, Team home, Team away, int days, boolean finished) {
        return Match.builder().id(ids++).externalId("e" + ids).round(round).homeTeam(home).awayTeam(away)
                .matchDate(START.plus(days, ChronoUnit.DAYS)).finished(finished).build();
    }

    private static Team team(long id, String name) {
        return Team.builder().id(id).name(name).build();
    }
}
