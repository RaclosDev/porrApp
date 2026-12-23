package app.porrapp.service.prediction;

import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.scoring.ScoringRuleSet;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class CustomBracketScoringServiceTest {
    private final MatchRepository matches = mock(MatchRepository.class);
    private final TeamRepository teams = mock(TeamRepository.class);
    private final CompetitionTeamRepository competitionTeams = mock(CompetitionTeamRepository.class);
    private final CustomBracketScoringService service = new CustomBracketScoringService(matches, teams, competitionTeams);

    @Test
    void scoresOnlyFinishedWinnersInTheirActualRound() {
        Competition competition = Competition.builder().id(9L)
                .ownerLeague(League.builder().id(7L).build()).build();
        Team a = Team.builder().name("A").competition(competition).build();
        Team b = Team.builder().name("B").competition(competition).build();
        Team c = Team.builder().name("C").competition(competition).build();
        Match first = Match.builder().round("bracket-1").homeTeam(a).awayTeam(b)
                .winnerTeam(a).finished(true).build();
        Match bye = Match.builder().round("bracket-1").homeTeam(c).build();
        Match finalMatch = Match.builder().round("bracket-2").homeTeam(a).awayTeam(c)
                .winnerTeam(a).finished(false).build();
        when(matches.findByCompetitionId(9L)).thenReturn(List.of(first, bye, finalMatch));
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of("A", "C"), List.of("A")));
        Prediction prediction = Prediction.builder().edition(Edition.builder().competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build()).bracketData(data).build();

        var score = service.score(prediction);
        assertEquals(60, score.getR32());
        assertEquals(60, score.getTotal());
    }

    @Test
    void groupPositionsAreScoredWithTheGroupOfEachParticipation() {
        Competition competition = Competition.builder().id(9L)
                .ownerLeague(League.builder().id(7L).build()).build();
        Team a = Team.builder().id(1L).name("A").competition(competition).build();
        Team b = Team.builder().id(2L).name("B").competition(competition).build();
        when(teams.findByCompetitionIdOrderByNameAsc(9L)).thenReturn(List.of(a, b));
        when(competitionTeams.groupByTeamId(9L)).thenReturn(java.util.Map.of(1L, "Norte", 2L, "Norte"));
        when(matches.findByCompetitionId(9L)).thenReturn(List.of(
                Match.builder().id(1L).round("group").groupName("Norte").homeTeam(a).awayTeam(b)
                        .homeScore(0).awayScore(2).finished(true).build()));
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of());
        data.setGroups(java.util.Map.of("Norte", List.of("B", "A")));
        Edition edition = Edition.builder().competition(competition).poolFormat(PoolFormat.FULL_BRACKET).build();
        Prediction prediction = Prediction.builder().edition(edition).bracketData(data).build();

        var score = service.score(prediction);

        int perPosition = app.porrapp.scoring.ScoringRuleSet.effectiveForEdition(edition).getGroupExactPositionPoints();
        assertEquals(2 * perPosition, score.getR1());
        assertEquals(2, score.getLog().size());
    }

    @Test
    void officialTournamentScoresEachRealKnockoutRound() {
        Competition worlds = Competition.builder().id(19L).externalId("lol.worlds").formatType("TOURNAMENT").build();
        Team a = Team.builder().name("A").competition(worlds).build();
        Team b = Team.builder().name("B").competition(worlds).build();
        Team c = Team.builder().name("C").competition(worlds).build();
        Team d = Team.builder().name("D").competition(worlds).build();
        when(matches.findByCompetitionId(19L)).thenReturn(List.of(
                Match.builder().id(1L).round("group").homeTeam(a).awayTeam(c).winnerTeam(c).finished(true).build(),
                Match.builder().id(2L).round("sf").homeTeam(a).awayTeam(b).winnerTeam(b).finished(true).build(),
                Match.builder().id(3L).round("sf").homeTeam(c).awayTeam(d).winnerTeam(c).finished(true).build(),
                Match.builder().id(4L).round("final").homeTeam(b).awayTeam(c).finished(false).build()));
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of("A", "C"), List.of("C")));
        Prediction prediction = Prediction.builder().edition(Edition.builder().competition(worlds)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build()).bracketData(data).build();

        var score = service.score(prediction);
        assertEquals(1, score.getLog().size());
        assertEquals("Ganador acertado: C", score.getLog().get(0).getMsg());
    }

    /** Un Worlds entero, de cuartos a la final: gana A a E en la final. */
    private ParticipantScoreDTO worlds(List<List<String>> picks) {
        Competition worlds = Competition.builder().id(19L).externalId("lol.worlds").formatType("TOURNAMENT").build();
        java.util.function.Function<String, Team> team = name -> Team.builder().name(name).competition(worlds).build();
        long[] id = {0};
        java.util.function.BiFunction<String, String, Match> played = (round, pair) -> Match.builder().id(++id[0])
                .round(round).matchDate(java.time.Instant.parse("2026-10-01T10:00:00Z").plusSeconds(3600 * id[0]))
                .homeTeam(team.apply(pair.substring(0, 1))).awayTeam(team.apply(pair.substring(1)))
                .winnerTeam(team.apply(pair.substring(0, 1))).finished(true).build();
        when(matches.findByCompetitionId(19L)).thenReturn(List.of(played.apply("qf", "AB"), played.apply("qf", "CD"),
                played.apply("qf", "EF"), played.apply("qf", "GH"), played.apply("sf", "AC"), played.apply("sf", "EG"),
                played.apply("final", "AE")));
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(picks);
        return service.score(Prediction.builder().edition(Edition.builder().competition(worlds).scoringRulesJson(ScoringRuleSet.defaults().toJson())
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build()).bracketData(data).build());
    }

    @Test
    void aWholeWorldsAddsEachRoundTheChampionAndTheRunnerUpOnce() {
        ParticipantScoreDTO perfect = worlds(List.of(List.of("A", "C", "E", "G"), List.of("A", "E"), List.of("A")));
        // Cuartos 4 × 20, semifinales 2 × 30, campeón 50 y subcampeón 30.
        assertEquals(80 + 60 + 50 + 30, perfect.getTotal());
        assertEquals(perfect.getTotal(), perfect.getLog().stream().mapToInt(ParticipantScoreDTO.LogEntry::getAmount).sum());
        assertEquals(1, perfect.getLog().stream().filter(entry -> entry.getMsg().startsWith("Subcampeón")).count());

        // Los dos finalistas, pero al revés: ni campeón ni subcampeón.
        assertEquals(80 + 60, worlds(List.of(List.of("A", "C", "E", "G"), List.of("A", "E"), List.of("E"))).getTotal());
        // Subcampeón acertado con otro campeón: solo el finalista que cae y su camino.
        assertEquals(3 * 20 + 30 + 30,
                worlds(List.of(List.of("B", "C", "E", "G"), List.of("C", "E"), List.of("C"))).getTotal());
        // Campeón acertado contra otro finalista.
        assertEquals(80 + 30 + 50, worlds(List.of(List.of("A", "C", "E", "G"), List.of("A", "G"), List.of("A"))).getTotal());
    }

    @Test
    void groupQualifiersAddUpWithTheExactPosition() {
        Competition competition = Competition.builder().id(9L).ownerLeague(League.builder().id(7L).build()).build();
        Team a = Team.builder().id(1L).name("A").competition(competition).build();
        Team b = Team.builder().id(2L).name("B").competition(competition).build();
        Team c = Team.builder().id(3L).name("C").competition(competition).build();
        when(teams.findByCompetitionIdOrderByNameAsc(9L)).thenReturn(List.of(a, b, c));
        when(competitionTeams.groupByTeamId(9L)).thenReturn(java.util.Map.of(1L, "Norte", 2L, "Norte", 3L, "Norte"));
        java.util.function.Function<Team[], Match> group = pair -> Match.builder().round("group").groupName("Norte")
                .homeTeam(pair[0]).awayTeam(pair[1]).homeScore(1).awayScore(0).finished(true).build();
        when(matches.findByCompetitionId(9L)).thenReturn(List.of(group.apply(new Team[]{a, b}),
                group.apply(new Team[]{a, c}), group.apply(new Team[]{b, c}),
                Match.builder().id(9L).round("bracket-1").homeTeam(a).awayTeam(b).finished(false).build()));
        java.util.function.Function<List<String>, Integer> groupPoints = order -> {
            PredictionDataDTO data = new PredictionDataDTO();
            data.setCustomRounds(List.of(List.of("A")));
            data.setGroups(java.util.Map.of("Norte", order));
            return service.score(Prediction.builder().edition(Edition.builder().competition(competition).scoringRulesJson(ScoringRuleSet.defaults().toJson())
                    .poolFormat(PoolFormat.FULL_BRACKET).build()).bracketData(data).build()).getR1();
        };
        assertEquals(2 * 5 + 3 * 5, groupPoints.apply(List.of("A", "B", "C")));
        assertEquals(2 * 5 + 5, groupPoints.apply(List.of("B", "A", "C")));
        assertEquals(5 + 5, groupPoints.apply(List.of("A", "C", "B")));
    }

    @Test
    void aBracketOfOneMatchScoresItsChampionAndItsRunnerUp() {
        Competition competition = Competition.builder().id(9L).ownerLeague(League.builder().id(7L).build()).build();
        Team a = Team.builder().name("A").competition(competition).build();
        Team b = Team.builder().name("B").competition(competition).build();
        when(matches.findByCompetitionId(9L)).thenReturn(List.of(Match.builder().round("bracket-1")
                .homeTeam(a).awayTeam(b).winnerTeam(a).finished(true).build()));
        java.util.function.Function<List<String>, Integer> total = round -> {
            PredictionDataDTO data = new PredictionDataDTO();
            data.setCustomRounds(java.util.Collections.singletonList(round));
            return service.score(Prediction.builder().edition(Edition.builder().competition(competition)
                    .scoringRulesJson(ScoringRuleSet.defaults().toJson()).poolFormat(PoolFormat.KNOCKOUTS_ONLY)
                    .build()).bracketData(data).build()).getTotal();
        };
        assertEquals(50 + 30, total.apply(List.of("A")));
        assertEquals(0, total.apply(List.of("B")));
        // Una ronda sin rellenar no rompe el cálculo.
        assertEquals(0, total.apply(null));
    }
}
