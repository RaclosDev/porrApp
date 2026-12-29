package app.porrapp.service.tournament;

import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.model.Competition;
import app.porrapp.model.GroupStanding;
import app.porrapp.model.Match;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.GroupStandingRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.util.AppTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StandingsServiceTest {

    @Mock
    private GroupStandingRepository standingRepository;

    @Mock
    private MatchRepository matchRepository;

    @Mock
    private CompetitionTeamRepository competitionTeamRepository;

    @Mock
    private ScoreInvalidationService scoreInvalidationService;

    @InjectMocks
    private StandingsService standingsService;

    private Team teamA;
    private Team teamB;
    private Team teamC;
    private Competition worldCup;

    @BeforeEach
    void setUp() {
        teamA = Team.builder().id(1L).name("TeamA").build();
        teamB = Team.builder().id(2L).name("TeamB").build();
        teamC = Team.builder().id(3L).name("TeamC").build();
        worldCup = Competition.builder().id(WORLD_CUP_ID).name("Mundial 2026")
                .externalId(Competition.WORLD_CUP_EXTERNAL_ID).build();
    }

    @Test
    void testSortByPoints() {
        GroupStanding gsA = GroupStanding.builder().team(teamA).points(3).build();
        GroupStanding gsB = GroupStanding.builder().team(teamB).points(6).build();
        GroupStanding gsC = GroupStanding.builder().team(teamC).points(0).build();


        List<GroupStanding> sorted = standingsService.sortGroupStandings(
                new java.util.ArrayList<>(Arrays.asList(gsA, gsB, gsC)), List.of());

        assertEquals("TeamB", sorted.get(0).getTeam().getName());
        assertEquals("TeamA", sorted.get(1).getTeam().getName());
        assertEquals("TeamC", sorted.get(2).getTeam().getName());
    }

    @Test
    void testSortByGoalDiffWhenPointsTied() {
        GroupStanding gsA = GroupStanding.builder().team(teamA).points(3).goalDiff(2).build();
        GroupStanding gsB = GroupStanding.builder().team(teamB).points(3).goalDiff(5).build();


        List<GroupStanding> sorted = standingsService.sortGroupStandings(
                new java.util.ArrayList<>(Arrays.asList(gsA, gsB)), List.of());

        assertEquals("TeamB", sorted.get(0).getTeam().getName(), "Mayor diferencia de goles gana");
    }

    @Test
    void testSortByGoalsForWhenPointsAndGoalDiffTied() {
        GroupStanding gsA = GroupStanding.builder().team(teamA).points(3).goalDiff(2).goalsFor(2).build();
        GroupStanding gsB = GroupStanding.builder().team(teamB).points(3).goalDiff(2).goalsFor(4).build();


        List<GroupStanding> sorted = standingsService.sortGroupStandings(
                new java.util.ArrayList<>(Arrays.asList(gsA, gsB)), List.of());

        assertEquals("TeamB", sorted.get(0).getTeam().getName(), "Mayores goles a favor gana");
    }

    @Test
    void testSortByHeadToHead() {
        // Empate absoluto en la clasificación general
        GroupStanding gsA = GroupStanding.builder().team(teamA).points(3).goalDiff(0).goalsFor(1).build();
        GroupStanding gsB = GroupStanding.builder().team(teamB).points(3).goalDiff(0).goalsFor(1).build();

        // Pero TeamA ganó a TeamB 1-0 en el enfrentamiento directo
        Match h2hMatch = Match.builder()
                .homeTeam(teamA).awayTeam(teamB)
                .homeScore(1).awayScore(0)
                .finished(true)
                .build();


        List<GroupStanding> sorted = standingsService.sortGroupStandings(
                new java.util.ArrayList<>(Arrays.asList(gsB, gsA)), List.of(h2hMatch));

        assertEquals("TeamA", sorted.get(0).getTeam().getName(), "TeamA gana por enfrentamiento directo");
    }

    @Test
    void headToHeadDecidesBeforeTheOverallGoalDifference() {
        Team teamD = Team.builder().id(4L).name("TeamD").build();
        // A y B con 6 puntos; B tiene +7 de diferencia y A -1, pero A ganó el enfrentamiento directo.
        List<Match> matches = List.of(
                Match.builder().homeTeam(teamA).awayTeam(teamB).homeScore(1).awayScore(0).finished(true).build(),
                Match.builder().homeTeam(teamA).awayTeam(teamC).homeScore(0).awayScore(3).finished(true).build(),
                Match.builder().homeTeam(teamA).awayTeam(teamD).homeScore(1).awayScore(0).finished(true).build(),
                Match.builder().homeTeam(teamB).awayTeam(teamC).homeScore(4).awayScore(0).finished(true).build(),
                Match.builder().homeTeam(teamB).awayTeam(teamD).homeScore(4).awayScore(0).finished(true).build(),
                Match.builder().homeTeam(teamC).awayTeam(teamD).homeScore(0).awayScore(0).finished(true).build());
        GroupStanding gsA = GroupStanding.builder().team(teamA).points(6).goalDiff(-1).goalsFor(2).build();
        GroupStanding gsB = GroupStanding.builder().team(teamB).points(6).goalDiff(7).goalsFor(8).build();
        GroupStanding gsC = GroupStanding.builder().team(teamC).points(4).goalDiff(-1).goalsFor(3).build();
        GroupStanding gsD = GroupStanding.builder().team(teamD).points(1).goalDiff(-5).goalsFor(0).build();

        List<GroupStanding> sorted = standingsService.sortGroupStandings(new ArrayList<>(List.of(gsB, gsC, gsD, gsA)), matches);

        assertEquals(List.of("TeamA", "TeamB", "TeamC", "TeamD"), sorted.stream().map(gs -> gs.getTeam().getName()).toList());
    }

    @Test
    void testFairPlayTieBreaker() {
        // Empate absoluto en TODO (0-0 en su partido, mismos puntos, misma diff)
        GroupStanding gsA = GroupStanding.builder().team(teamA).points(3).goalDiff(0).goalsFor(0).fairPlayPoints(-5).build();
        GroupStanding gsB = GroupStanding.builder().team(teamB).points(3).goalDiff(0).goalsFor(0).fairPlayPoints(-2).build();

        Match h2hMatch = Match.builder()
                .homeTeam(teamA).awayTeam(teamB)
                .homeScore(0).awayScore(0)
                .finished(true)
                .build();


        List<GroupStanding> sorted = standingsService.sortGroupStandings(
                new java.util.ArrayList<>(Arrays.asList(gsA, gsB)), List.of(h2hMatch));

        assertEquals("TeamB", sorted.get(0).getTeam().getName(), "TeamB gana por desempate de Fair Play (menos puntos negativos)");
    }

    @Test
    void testEliminatedThirdsInOfficialPoints() {
        List<GroupStanding> all = new java.util.ArrayList<>();
        String[] groups = {"A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"};
        for (int i = 0; i < 12; i++) {
            String g = groups[i];
            Team t1 = Team.builder().id(i * 3L + 100).name("T1_" + g).build();
            Team t2 = Team.builder().id(i * 3L + 101).name("T2_" + g).build();
            Team t3 = Team.builder().id(i * 3L + 102).name("T3_" + g).build();
            
            all.add(GroupStanding.builder().groupName(g).team(t1).points(9).matchesPlayed(3).build());
            all.add(GroupStanding.builder().groupName(g).team(t2).points(6).matchesPlayed(3).build());
            int thirdPts = i < 8 ? 3 : 0;
            all.add(GroupStanding.builder().groupName(g).team(t3).points(thirdPts).matchesPlayed(3).build());
        }
        
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(WORLD_CUP_ID)).thenReturn(all);
        
        var result = standingsService.getGroupPoints(worldCup);
        
        assertEquals(-1, result.get("L").get("T3_L").get("status"));
        assertEquals(-1, result.get("I").get("T3_I").get("status"));
    }

    @Test
    void recalculationInvalidatesBracketScoresOnlyWhenTheStandingsChange() {
        Team spain = Team.builder().id(1L).name("España").build();
        Team uruguay = Team.builder().id(2L).name("Uruguay").build();
        Match played = Match.builder().id(10L).round("group").groupName("H").homeTeam(spain).awayTeam(uruguay)
                .homeScore(2).awayScore(0).finished(true).matchDate(AppTime.fromLocal(LocalDateTime.of(2026, 6, 15, 21, 0))).build();
        when(competitionTeamRepository.findGroupTeams(WORLD_CUP_ID)).thenReturn(List.of(drawn(spain), drawn(uruguay)));
        givenWorldCupMatches(played);
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(WORLD_CUP_ID)).thenReturn(List.of());

        standingsService.recalculate(worldCup);

        verify(scoreInvalidationService).invalidateCompetition(WORLD_CUP_ID);
        ArgumentCaptor<List<GroupStanding>> saved = ArgumentCaptor.captor();
        verify(standingRepository).saveAll(saved.capture());
        assertEquals(3, saved.getValue().get(0).getPoints());
        assertEquals(WORLD_CUP_ID, saved.getValue().get(0).getCompetition().getId());

        // Mismos partidos sobre la clasificación ya guardada: nada que recalcular.
        clearInvocations(scoreInvalidationService, standingRepository);
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(WORLD_CUP_ID)).thenReturn(new ArrayList<>(saved.getValue()));

        standingsService.recalculate(worldCup);

        verify(standingRepository).saveAll(anyList());
        verify(scoreInvalidationService, never()).invalidateCompetition(WORLD_CUP_ID);
    }

    @Test
    void recalculatesWithTheWorldCupMatchesItIsGivenWithoutReadingThemAgain() {
        Team spain = Team.builder().id(1L).name("España").build();
        Team uruguay = Team.builder().id(2L).name("Uruguay").build();
        Match played = Match.builder().id(10L).round("group").groupName("H").homeTeam(spain).awayTeam(uruguay)
                .homeScore(0).awayScore(1).finished(true).matchDate(AppTime.fromLocal(LocalDateTime.of(2026, 6, 15, 21, 0))).build();
        when(competitionTeamRepository.findGroupTeams(WORLD_CUP_ID)).thenReturn(List.of(drawn(spain), drawn(uruguay)));
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(WORLD_CUP_ID)).thenReturn(List.of());

        standingsService.recalculate(worldCup, List.of(played));

        ArgumentCaptor<List<GroupStanding>> saved = ArgumentCaptor.captor();
        verify(standingRepository).saveAll(saved.capture());
        assertEquals("Uruguay", saved.getValue().get(0).getTeam().getName());
        assertEquals(3, saved.getValue().get(0).getPoints());
        verifyNoInteractions(matchRepository);
    }

    @Test
    void theThirdOfEachGroupCarriesItsPlaceAmongThirdsByTheTournamentRules() {
        // Dos terceros con 3 puntos y 2-2: «Ganador» ganó un partido y vio más tarjetas; «Empates» empató los tres.
        Team winner = Team.builder().id(1L).name("Ganador").build();
        Team drawer = Team.builder().id(2L).name("Empates").build();
        Team rival = Team.builder().id(3L).name("Rival").build();
        List<GroupStanding> rows = List.of(
                GroupStanding.builder().groupName("A").team(rival).points(9).position(1).matchesPlayed(3).build(),
                GroupStanding.builder().groupName("A").team(winner).points(3).goalDiff(0).goalsFor(2)
                        .fairPlayPoints(-5).position(3).matchesPlayed(3).build(),
                GroupStanding.builder().groupName("B").team(drawer).points(3).goalDiff(0).goalsFor(2)
                        .fairPlayPoints(-1).position(3).matchesPlayed(3).build());
        Match win = Match.builder().round("group").groupName("A").homeTeam(winner).awayTeam(rival)
                .homeScore(2).awayScore(0).finished(true).build();

        // La UEFA mira las victorias antes que las tarjetas, y para eso lee los partidos.
        Competition euro = Competition.builder().id(9L).name("Eurocopa 2024").externalId("uefa.euro").build();
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(9L)).thenReturn(rows);
        when(matchRepository.findByCompetitionId(9L)).thenReturn(List.of(win));

        var euroPoints = standingsService.getGroupPoints(euro);

        assertEquals(1, euroPoints.get("A").get("Ganador").get("third"));
        assertEquals(2, euroPoints.get("B").get("Empates").get("third"));
        assertEquals(false, euroPoints.get("A").get("Rival").containsKey("third"));

        // La FIFA pasa de los goles a las tarjetas con lo que ya dice la clasificación.
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(WORLD_CUP_ID)).thenReturn(rows);

        var worldCupPoints = standingsService.getGroupPoints(worldCup);

        assertEquals(1, worldCupPoints.get("B").get("Empates").get("third"));
        assertEquals(2, worldCupPoints.get("A").get("Ganador").get("third"));
        verify(matchRepository, never()).findByCompetitionId(WORLD_CUP_ID);
    }

    private static final long WORLD_CUP_ID = 2L;

    /** El equipo, sorteado en el grupo H del torneo. */
    private static app.porrapp.model.CompetitionTeam drawn(Team team) {
        return app.porrapp.model.CompetitionTeam.builder().team(team).groupName("H").build();
    }

    private void givenWorldCupMatches(Match... matches) {
        when(matchRepository.findByCompetitionId(WORLD_CUP_ID)).thenReturn(List.of(matches));
    }

    @Test
    void aTournamentWithoutSeededGroupsTakesThemFromItsOwnGroupMatches() {
        Competition cup = Competition.builder().id(7L).name("Copa Libertadores").externalId("conmebol.libertadores").build();
        Team flamengo = Team.builder().id(1L).name("Flamengo").build();
        Team penarol = Team.builder().id(2L).name("Peñarol").build();
        Team boca = Team.builder().id(3L).name("Boca Juniors").build();
        Team colo = Team.builder().id(4L).name("Colo-Colo").build();
        Match groupA = Match.builder().id(10L).round("group").groupName("A").homeTeam(flamengo).awayTeam(penarol)
                .homeScore(1).awayScore(1).finished(true).build();
        Match groupB = Match.builder().id(11L).round("group").groupName("B").homeTeam(boca).awayTeam(colo)
                .homeScore(0).awayScore(2).finished(true).build();
        Match knockout = Match.builder().id(12L).round("r16").homeTeam(flamengo).awayTeam(colo).build();
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(7L)).thenReturn(List.of());

        standingsService.recalculate(cup, List.of(groupA, groupB, knockout));

        ArgumentCaptor<List<GroupStanding>> saved = ArgumentCaptor.captor();
        verify(standingRepository).saveAll(saved.capture());
        List<GroupStanding> rows = saved.getValue();
        assertEquals(List.of("A", "A", "B", "B"), rows.stream().map(GroupStanding::getGroupName).toList());
        assertEquals("Colo-Colo", rows.get(2).getTeam().getName());
        assertEquals(1, rows.get(2).getPosition());
        assertEquals(3, rows.get(2).getPoints());
        assertEquals(List.of(7L, 7L, 7L, 7L), rows.stream().map(row -> row.getCompetition().getId()).toList());
        verify(scoreInvalidationService).invalidateCompetition(7L);
        // Los equipos con grupo sorteado son cosa del torneo que los tiene, no de este.
        verifyNoInteractions(competitionTeamRepository);
    }

    @Test
    void groupStageEndsWithTheWorldCupGroupMatchesWhateverOtherCompetitionsHavePending() {
        List<GroupStanding> all = new java.util.ArrayList<>();
        String[] groups = {"A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"};
        for (int i = 0; i < 12; i++) {
            String g = groups[i];
            all.add(GroupStanding.builder().groupName(g).team(Team.builder().id(i * 3L + 100).name("T1_" + g).build())
                    .points(9).matchesPlayed(3).build());
            all.add(GroupStanding.builder().groupName(g).team(Team.builder().id(i * 3L + 101).name("T2_" + g).build())
                    .points(6).matchesPlayed(3).build());
            // Ningún tercero tiene sus tres partidos: solo el fin de la fase de grupos decide los eliminados.
            all.add(GroupStanding.builder().groupName(g).team(Team.builder().id(i * 3L + 102).name("T3_" + g).build())
                    .points(i < 8 ? 3 : 0).matchesPlayed(2).build());
        }
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(WORLD_CUP_ID)).thenReturn(all);
        Match worldCupGroupMatch = Match.builder().round("group").groupName("A").finished(true).build();
        Match cupMatchStillToPlay = Match.builder().round("group").finished(false).build();
        lenient().when(matchRepository.findAll()).thenReturn(List.of(worldCupGroupMatch, cupMatchStillToPlay));
        givenWorldCupMatches(worldCupGroupMatch);

        var result = standingsService.getGroupPoints(worldCup);

        assertEquals(-1, result.get("L").get("T3_L").get("status"));
        assertEquals(0, result.get("A").get("T3_A").get("status"));
    }

    @Test
    void eachTeamCarriesItsCancelledGroupMatches() {
        when(standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(WORLD_CUP_ID)).thenReturn(List.of(
                GroupStanding.builder().groupName("A").team(teamA).points(3).position(1).matchesPlayed(1).build(),
                GroupStanding.builder().groupName("A").team(teamB).points(0).position(2).matchesPlayed(1).build()));
        when(matchRepository.findByCompetitionIdAndStatus(WORLD_CUP_ID, app.porrapp.model.MatchStatusNormalized.CANCELLED))
                .thenReturn(List.of(Match.builder().round("group").groupName("a").homeTeam(teamB).awayTeam(teamC).build(),
                        Match.builder().round("r16").homeTeam(teamA).awayTeam(teamB).build()));

        var group = standingsService.getGroupPoints(worldCup).get("A");

        assertEquals(1, group.get("TeamB").get("cancelled"));
        assertEquals(false, group.get("TeamA").containsKey("cancelled"));
    }
}
