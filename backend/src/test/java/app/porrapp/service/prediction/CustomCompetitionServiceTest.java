package app.porrapp.service.prediction;

import app.porrapp.dto.CustomMatchRequest;
import app.porrapp.dto.CustomResultRequest;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.repository.MembershipRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CustomCompetitionServiceTest {
    @Mock app.porrapp.repository.LeagueRepository leagues;
    @Mock EditionRepository editions;
    @Mock TeamRepository teams;
    @Mock app.porrapp.repository.CompetitionTeamRepository competitionTeams;
    @Mock MatchRepository matches;
    @Mock ScoreInvalidationService scores;
    @Mock MatchPointsService matchPointsService;
    @Mock PredictionRepository predictions;
    @Mock UserAccountRepository users;
    @Mock MembershipRepository memberships;
    @Mock CustomLockService lockService;
    @Mock ReopeningGuard reopeningGuard;
    @InjectMocks CustomCompetitionService service;

    private final Long leagueId = 7L;
    private Competition competition;

    @BeforeEach
    void setup() {
        League league = League.builder().adminUser(UserAccount.builder().googleEmail("admin@example.com").build()).build();
        league.setId(leagueId);
        competition = Competition.builder().name("Torneo local").ownerLeague(league).build();
        competition.setId(9L);
        lenient().when(editions.findByLeagueIdAndStatus(leagueId, "ACTIVE"))
                .thenReturn(Optional.of(Edition.builder().league(league).competition(competition).build()));
    }

    @Test
    void nonAdminCannotAddTeams() {
        assertThrows(BusinessException.class, () -> service.addTeam(leagueId, "other@example.com", "Azules"));
        verifyNoInteractions(teams);
    }

    @Test
    void outsiderCannotReadCustomTeamsOrMatches() {
        assertThrows(BusinessException.class,
                () -> service.teams(leagueId, "other@example.com"));
        assertThrows(BusinessException.class,
                () -> service.matches(leagueId, "other@example.com"));
        verifyNoInteractions(teams, matches);
    }

    @Test
    void matchRejectsTeamFromAnotherCompetition() {
        Team foreign = Team.builder().name("Azules").competition(Competition.builder().build()).build();
        when(teams.findById(1L)).thenReturn(Optional.of(foreign));
        assertThrows(BusinessException.class, () -> service.addMatch(leagueId, "admin@example.com",
                new CustomMatchRequest(1L, 2L, app.porrapp.util.AppTime.fromLocal(java.time.LocalDateTime.now().plusDays(1)))));
        verifyNoInteractions(matches);
    }

    @Test
    void createsFirstRoundWithByeForOwnedTeam() {
        Team home = Team.builder().id(1L).name("Azules").competition(competition).build();
        when(teams.findById(1L)).thenReturn(Optional.of(home));
        when(predictions.existsByEditionLeagueId(leagueId)).thenReturn(false);
        when(matches.findByCompetitionId(competition.getId())).thenReturn(java.util.List.of());
        when(matches.save(any(Match.class))).thenAnswer(invocation -> {
            Match saved = invocation.getArgument(0);
            saved.setId(12L);
            return saved;
        });

        service.addMatch(leagueId, "admin@example.com",
                new CustomMatchRequest(1L, null, null, "bracket-1"));

        verify(matches).save(argThat(match -> "bracket-1".equals(match.getRound())
                && match.getAwayTeam() == null));
    }

    @Test
    void aTeamsGroupIsSavedOnItsParticipationInTheCompetition() {
        lenient().when(editions.findByLeagueIdAndStatus(leagueId, "ACTIVE")).thenReturn(Optional.of(
                Edition.builder().league(competition.getOwnerLeague()).competition(competition)
                        .poolFormat(app.porrapp.model.PoolFormat.FULL_BRACKET).build()));
        when(teams.save(any(Team.class))).thenAnswer(invocation -> {
            Team saved = invocation.getArgument(0);
            saved.setId(31L);
            return saved;
        });

        var added = service.addTeam(leagueId, "admin@example.com", " Azules ", " Norte ", null);

        assertEquals("Azules", added.team().getName());
        assertEquals("Norte", added.groupName());
        verify(competitionTeams).save(argThat(participation -> participation.getCompetition() == competition
                && participation.getTeam() == added.team() && "Norte".equals(participation.getGroupName())));
    }

    @Test
    void aTeamWithoutGroupStageStillJoinsItsCompetition() {
        when(teams.save(any(Team.class))).thenAnswer(invocation -> invocation.getArgument(0));

        var added = service.addTeam(leagueId, "admin@example.com", "Azules", null, null);

        assertNull(added.groupName());
        verify(competitionTeams).save(argThat(participation -> participation.getTeam() == added.team()
                && participation.getGroupName() == null));
    }

    @Test
    void aGroupMatchNeedsBothTeamsInTheSameGroupOfTheCompetition() {
        lenient().when(editions.findByLeagueIdAndStatus(leagueId, "ACTIVE")).thenReturn(Optional.of(
                Edition.builder().league(competition.getOwnerLeague()).competition(competition)
                        .poolFormat(app.porrapp.model.PoolFormat.FULL_BRACKET).build()));
        for (long id = 1; id <= 3; id++) {
            when(teams.findById(id)).thenReturn(Optional.of(
                    Team.builder().id(id).name("Equipo " + id).competition(competition).build()));
        }
        when(competitionTeams.groupByTeamId(9L)).thenReturn(java.util.Map.of(1L, "Norte", 2L, "Norte", 3L, "Sur"));
        when(matches.save(any(Match.class))).thenAnswer(invocation -> invocation.getArgument(0));
        LocalDateTime date = LocalDateTime.now().plusDays(1);

        service.addMatch(leagueId, "admin@example.com", new CustomMatchRequest(1L, 2L, app.porrapp.util.AppTime.fromLocal(date), "group"));

        verify(matches).save(argThat(match -> "group".equals(match.getRound()) && "Norte".equals(match.getGroupName())));
        assertThrows(BusinessException.class, () -> service.addMatch(leagueId, "admin@example.com",
                new CustomMatchRequest(1L, 3L, app.porrapp.util.AppTime.fromLocal(date), "group")));
    }

    @Test
    void theSameGroupMatchIsNotCreatedTwiceButTheReturnLegIs() {
        lenient().when(editions.findByLeagueIdAndStatus(leagueId, "ACTIVE")).thenReturn(Optional.of(
                Edition.builder().league(competition.getOwnerLeague()).competition(competition)
                        .poolFormat(app.porrapp.model.PoolFormat.FULL_BRACKET).build()));
        for (long id = 1; id <= 2; id++) {
            when(teams.findById(id)).thenReturn(Optional.of(
                    Team.builder().id(id).name("Equipo " + id).competition(competition).build()));
        }
        when(competitionTeams.groupByTeamId(9L)).thenReturn(java.util.Map.of(1L, "Norte", 2L, "Norte"));
        java.util.List<Match> created = new java.util.ArrayList<>();
        when(matches.findByCompetitionId(9L)).thenReturn(created);
        when(matches.save(any(Match.class))).thenAnswer(invocation -> {
            created.add(invocation.getArgument(0));
            return invocation.getArgument(0);
        });
        LocalDateTime date = LocalDateTime.now().plusDays(1);

        service.addMatch(leagueId, "admin@example.com", new CustomMatchRequest(1L, 2L, app.porrapp.util.AppTime.fromLocal(date), "group"));

        assertThrows(BusinessException.class, () -> service.addMatch(leagueId, "admin@example.com",
                new CustomMatchRequest(1L, 2L, app.porrapp.util.AppTime.fromLocal(date), "group")));
        service.addMatch(leagueId, "admin@example.com", new CustomMatchRequest(2L, 1L, app.porrapp.util.AppTime.fromLocal(date.plusDays(7)), "group"));
        assertEquals(2, created.size());
    }

    @Test
    void rejectsRoundsBeyondTheFinalAndExtraMatchesInARound() {
        bracketEdition();
        Team home = Team.builder().id(1L).name("Azules").competition(competition).build();
        Team away = Team.builder().id(2L).name("Rojos").competition(competition).build();
        when(teams.findById(1L)).thenReturn(Optional.of(home));
        when(teams.findById(2L)).thenReturn(Optional.of(away));
        Match first = Match.builder().round("bracket-1").build();
        Match second = Match.builder().round("bracket-1").build();
        when(matches.findByCompetitionId(competition.getId())).thenReturn(java.util.List.of(first, second));

        assertThrows(BusinessException.class, () -> service.addMatch(leagueId, "admin@example.com",
                new CustomMatchRequest(1L, 2L, null, "bracket-3")));

        when(matches.findByCompetitionId(competition.getId())).thenReturn(java.util.List.of(
                first, second, Match.builder().round("bracket-2").build()));
        assertThrows(BusinessException.class, () -> service.addMatch(leagueId, "admin@example.com",
                new CustomMatchRequest(1L, 2L, null, "bracket-2")));
        verify(matches, never()).save(any());
    }

    @Test
    void rejectsTheSameTeamTwiceInALaterRound() {
        bracketEdition();
        Team home = Team.builder().id(1L).name("Azules").competition(competition).build();
        Team away = Team.builder().id(2L).name("Rojos").competition(competition).build();
        when(teams.findById(1L)).thenReturn(Optional.of(home));
        when(teams.findById(2L)).thenReturn(Optional.of(away));
        when(matches.findByCompetitionId(competition.getId())).thenReturn(java.util.List.of(
                Match.builder().round("bracket-1").build(),
                Match.builder().round("bracket-1").build(),
                Match.builder().round("bracket-1").build(),
                Match.builder().round("bracket-1").build(),
                Match.builder().round("bracket-2").homeTeam(home).build()));

        assertThrows(BusinessException.class, () -> service.addMatch(leagueId, "admin@example.com",
                new CustomMatchRequest(1L, 2L, null, "bracket-2")));
        verify(matches, never()).save(any());
    }

    @Test
    void rejectsATeamThatIsAlreadyOut() {
        bracketEdition();
        Team home = Team.builder().id(1L).name("Azules").competition(competition).build();
        Team away = Team.builder().id(2L).name("Rojos").competition(competition).build();
        Team rival = Team.builder().id(3L).name("Verdes").competition(competition).build();
        when(teams.findById(1L)).thenReturn(Optional.of(home));
        when(teams.findById(2L)).thenReturn(Optional.of(away));
        when(matches.findByCompetitionId(competition.getId())).thenReturn(java.util.List.of(
                Match.builder().round("bracket-1").homeTeam(home).awayTeam(rival).winnerTeam(rival).finished(true).build(),
                Match.builder().round("bracket-1").homeTeam(away).build()));

        BusinessException out = assertThrows(BusinessException.class, () -> service.addMatch(leagueId,
                "admin@example.com", new CustomMatchRequest(1L, 2L, null, "bracket-2")));
        assertEquals("Azules ya está eliminado", out.getMessage());
        verify(matches, never()).save(any());
    }

    @Test
    void aRoundLongerThanItsColumnIsInvalid() {
        try (var factory = jakarta.validation.Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            assertTrue(validator.validate(new CustomMatchRequest(1L, 2L, null, "x".repeat(255))).isEmpty());
            assertEquals(1, validator.validate(new CustomMatchRequest(1L, 2L, null, "x".repeat(256))).size());
        }
    }

    @Test
    void rejectsALaterTieBetweenTwoTeamsOfTheSameTie() {
        bracketEdition();
        java.util.List<Match> first = new java.util.ArrayList<>();
        for (long tie = 0; tie < 4; tie++) {
            Team home = Team.builder().id(tie * 2 + 1).name("E" + (tie * 2 + 1)).competition(competition).build();
            Team away = Team.builder().id(tie * 2 + 2).name("E" + (tie * 2 + 2)).competition(competition).build();
            lenient().when(teams.findById(home.getId())).thenReturn(Optional.of(home));
            lenient().when(teams.findById(away.getId())).thenReturn(Optional.of(away));
            first.add(Match.builder().id(tie + 1).round("bracket-1").homeTeam(home).awayTeam(away).build());
        }
        when(matches.findByCompetitionId(competition.getId())).thenReturn(first);
        lenient().when(matches.save(any(Match.class))).thenAnswer(invocation -> invocation.getArgument(0));

        // Del mismo cruce de cuartos, y en la final dos que se cruzarían en semifinales.
        for (var impossible : java.util.List.of(new CustomMatchRequest(1L, 2L, null, "bracket-2"),
                new CustomMatchRequest(1L, 3L, null, "bracket-3"))) {
            BusinessException error = assertThrows(BusinessException.class,
                    () -> service.addMatch(leagueId, "admin@example.com", impossible));
            assertTrue(error.getMessage().contains("salen del mismo cruce"));
        }
        verify(matches, never()).save(any());
        service.addMatch(leagueId, "admin@example.com", new CustomMatchRequest(1L, 3L, null, "bracket-2"));
        service.addMatch(leagueId, "admin@example.com", new CustomMatchRequest(1L, 5L, null, "bracket-3"));
        verify(matches, times(2)).save(any());
    }

    private Edition bracketEdition() {
        Edition edition = Edition.builder().league(competition.getOwnerLeague()).competition(competition)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY).build();
        when(editions.findByLeagueIdAndStatus(leagueId, "ACTIVE")).thenReturn(Optional.of(edition));
        lenient().when(predictions.existsByEditionLeagueId(leagueId)).thenReturn(false);
        return edition;
    }

    @Test
    void firstMatchModeFollowsTheFirstMatchMinusTheMargin() {
        Edition edition = bracketEdition();
        Instant lock = Instant.now().plus(3, ChronoUnit.DAYS);
        when(lockService.firstMatchLock(edition)).thenReturn(lock);

        service.setLockConfig(leagueId, "admin@example.com", app.porrapp.model.PredictionLockMode.FIRST_MATCH,
                2 * 24 * 60, null);

        assertEquals(app.porrapp.model.PredictionLockMode.FIRST_MATCH, edition.getLockMode());
        assertEquals(2 * 24 * 60, edition.getLockOffsetMinutes());
        assertEquals(lock, edition.getLockDate());
    }

    @Test
    void progressiveModesHaveNoSingleLockDate() {
        Edition edition = bracketEdition();
        edition.setLockDate(Instant.now().plus(1, ChronoUnit.DAYS));

        service.setLockConfig(leagueId, "admin@example.com", app.porrapp.model.PredictionLockMode.PER_MATCH, 30, null);

        assertNull(edition.getLockDate());
        assertEquals(30, edition.getLockOffsetMinutes());
    }

    @Test
    void fixedDateNeedsTheDate() {
        bracketEdition();
        BusinessException missing = assertThrows(BusinessException.class, () -> service.setLockConfig(leagueId,
                "admin@example.com", app.porrapp.model.PredictionLockMode.FIXED_DATE, null, null));
        assertEquals(400, missing.getStatus().value());
        assertTrue(missing.getMessage().contains("hace falta la fecha de cierre"));
    }

    @Test
    void aNewBracketWithoutLockFollowsItsFirstMatch() {
        Edition edition = bracketEdition();
        edition.setLockMode(app.porrapp.model.PredictionLockMode.FIRST_MATCH);
        Instant lock = Instant.now().plus(5, ChronoUnit.DAYS);
        when(lockService.firstMatchLock(edition)).thenReturn(lock);

        service.applyDefaultLock(leagueId);
        assertEquals(lock, edition.getLockDate());

        // Si la competición ya ha empezado, ese cierre ya habría pasado: hay que elegir otro.
        when(lockService.firstMatchLock(edition)).thenReturn(Instant.now().minus(1, ChronoUnit.DAYS));
        assertThrows(BusinessException.class, () -> service.applyDefaultLock(leagueId));
    }

    @Test
    void rejectsMarginsOutsideZeroToThirtyDays() {
        Edition edition = bracketEdition();
        assertThrows(BusinessException.class, () -> service.setLockConfig(leagueId, "admin@example.com",
                app.porrapp.model.PredictionLockMode.PER_ROUND, 30 * 24 * 60 + 1, null));
        assertThrows(BusinessException.class, () -> service.setLockConfig(leagueId, "admin@example.com",
                app.porrapp.model.PredictionLockMode.PER_ROUND, -5, null));
        assertEquals(app.porrapp.model.PredictionLockMode.FIXED_DATE, edition.getLockMode());
    }

    @Test
    void changesToPerMatchAfterPredictions() {
        Edition edition = bracketEdition();
        edition.setLockDate(Instant.now().plus(2, ChronoUnit.DAYS));

        service.setLockConfig(leagueId, "admin@example.com",
                app.porrapp.model.PredictionLockMode.PER_MATCH, 0, null);

        assertEquals(app.porrapp.model.PredictionLockMode.PER_MATCH, edition.getLockMode());
        assertNull(edition.getLockDate());
    }

    @Test
    void survivorClosesLikeAMatchdayLeague() {
        Edition edition = bracketEdition();
        edition.setPoolFormat(app.porrapp.model.PoolFormat.SURVIVOR);
        edition.setLockDate(Instant.now().plus(2, ChronoUnit.DAYS));

        service.setLockConfig(leagueId, "admin@example.com",
                app.porrapp.model.PredictionLockMode.PER_DAY, 60, null);

        assertEquals(app.porrapp.model.PredictionLockMode.PER_DAY, edition.getLockMode());
        assertEquals(60, edition.getLockOffsetMinutes());
        // Una fecha única cerraría todas las elecciones a la vez.
        assertNull(edition.getLockDate());
        assertThrows(BusinessException.class, () -> service.setLockConfig(leagueId, "admin@example.com",
                app.porrapp.model.PredictionLockMode.FIXED_DATE, 0, Instant.now().plus(1, ChronoUnit.DAYS)));
    }

    @Test
    void changingTheCriterionWithNothingClosedIsAllowed() {
        Edition edition = bracketEdition();
        edition.setLockMode(app.porrapp.model.PredictionLockMode.PER_ROUND);

        service.setLockConfig(leagueId, "admin@example.com",
                app.porrapp.model.PredictionLockMode.PER_MATCH, 0, null);

        assertEquals(app.porrapp.model.PredictionLockMode.PER_MATCH, edition.getLockMode());
    }

    @Test
    void adminChangesTeamLogoEvenAfterPredictions() {
        Team selected = Team.builder().id(1L).name("T1").competition(competition).build();
        when(teams.findById(1L)).thenReturn(Optional.of(selected));

        Team updated = service.setTeamLogo(leagueId, 1L, "admin@example.com", "  https://cdn.example.com/t1.png ").team();

        assertEquals("https://cdn.example.com/t1.png", updated.getLogoUrl());
        verifyNoInteractions(predictions);
        assertNull(service.setTeamLogo(leagueId, 1L, "admin@example.com", " ").team().getLogoUrl());
    }

    @Test
    void aLogoAddressWithAccentedDomainIsStoredInAscii() {
        Team selected = Team.builder().id(3L).name("Azules").competition(competition).build();
        when(teams.findById(3L)).thenReturn(Optional.of(selected));

        service.setTeamLogo(leagueId, 3L, "admin@example.com", "https://peñasur.es:8443/escudo_ñ.png");
        assertEquals("https://xn--peasur-xwa.es:8443/escudo_ñ.png", selected.getLogoUrl());
        for (String bad : java.util.List.of("https://ana@peñasur.es/a.png", "http://peñasur.es/a.png", "https://peña sur.es/a.png",
                "https://pe_ña.es/a.png")) {
            assertThrows(BusinessException.class,
                    () -> service.setTeamLogo(leagueId, 3L, "admin@example.com", bad), bad);
        }
    }

    @Test
    void rejectsLogosThatAreNotHttpsOrFromOtherUsers() {
        Team selected = Team.builder().id(1L).name("T1").competition(competition).build();
        lenient().when(teams.findById(1L)).thenReturn(Optional.of(selected));

        for (String url : java.util.List.of("http://cdn.example.com/t1.png", "javascript:alert(1)", "/img/t1.png")) {
            assertThrows(BusinessException.class, () -> service.setTeamLogo(leagueId, 1L, "admin@example.com", url));
        }
        assertThrows(BusinessException.class,
                () -> service.setTeamLogo(leagueId, 1L, "other@example.com", "https://cdn.example.com/t1.png"));
        assertNull(selected.getLogoUrl());
    }

    @Test
    void cannotDeleteTeamUsedInAConfiguredMatch() {
        Team selected = Team.builder().id(1L).name("Azules").competition(competition).build();
        when(teams.findById(1L)).thenReturn(Optional.of(selected));
        when(predictions.existsByEditionLeagueId(leagueId)).thenReturn(false);
        when(matches.findByCompetitionId(competition.getId())).thenReturn(java.util.List.of(
                Match.builder().homeTeam(selected).competition(competition).build()));

        assertThrows(BusinessException.class,
                () -> service.deleteTeam(leagueId, 1L, "admin@example.com"));
        verify(teams, never()).delete(any());
    }

    @Test
    void byMatchdaysATeamWithoutMatchesCanGoEvenWithPredictions() {
        Edition edition = Edition.builder().league(competition.getOwnerLeague()).competition(competition)
                .poolFormat(app.porrapp.model.PoolFormat.MATCH_DAY).build();
        when(editions.findByLeagueIdAndStatus(leagueId, "ACTIVE")).thenReturn(Optional.of(edition));
        Team idle = Team.builder().id(1L).name("Azules").competition(competition).build();
        Team busy = Team.builder().id(2L).name("Rojos").competition(competition).build();
        when(teams.findById(1L)).thenReturn(Optional.of(idle));
        when(teams.findById(2L)).thenReturn(Optional.of(busy));
        lenient().when(predictions.existsByEditionLeagueId(leagueId)).thenReturn(true);
        when(matches.findByCompetitionId(competition.getId())).thenReturn(java.util.List.of(
                Match.builder().homeTeam(busy).competition(competition).build()));

        service.deleteTeam(leagueId, 1L, "admin@example.com");
        verify(teams).delete(idle);
        assertThrows(BusinessException.class, () -> service.deleteTeam(leagueId, 2L, "admin@example.com"));

        edition.setPoolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY);
        assertThrows(BusinessException.class, () -> service.deleteTeam(leagueId, 1L, "admin@example.com"));
    }

    @Test
    void setsFutureDeadlineBeforeAnyonePredicts() {
        League league = competition.getOwnerLeague();
        Edition edition = Edition.builder().league(league).competition(competition)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY).build();
        when(editions.findByLeagueIdAndStatus(leagueId, "ACTIVE")).thenReturn(Optional.of(edition));
        Instant deadline = Instant.now().plus(2, ChronoUnit.DAYS);

        service.setLockConfig(leagueId, "admin@example.com", PredictionLockMode.FIXED_DATE, 0, deadline);

        assertEquals(deadline, edition.getLockDate());
    }

    @Test
    void aFixedDeadlineCannotFallAfterTheFirstMatchOfAnOfficialBracket() {
        League league = competition.getOwnerLeague();
        Edition edition = Edition.builder().league(league).competition(competition)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY).build();
        when(editions.findByLeagueIdAndStatus(leagueId, "ACTIVE")).thenReturn(Optional.of(edition));
        Instant firstMatch = Instant.parse("2099-11-03T22:00:00Z");
        when(lockService.bracketClosesAt(edition)).thenReturn(firstMatch);

        BusinessException error = assertThrows(BusinessException.class, () -> service.setLockConfig(leagueId,
                "admin@example.com", PredictionLockMode.FIXED_DATE, 0, firstMatch.plus(1, ChronoUnit.HOURS)));
        assertTrue(error.getMessage().contains("anterior al primer cruce (3/11/2099 23:00)"), error.getMessage());

        service.setLockConfig(leagueId, "admin@example.com", PredictionLockMode.FIXED_DATE, 0, firstMatch);
        assertEquals(firstMatch, edition.getLockDate());
    }

    @Test
    void resultUpdatesMatchAndInvalidatesScores() {
        Team home = Team.builder().name("Azules").competition(competition).build();
        Team away = Team.builder().name("Rojos").competition(competition).build();
        Match match = Match.builder().competition(competition).homeTeam(home).awayTeam(away).build();
        match.setId(12L);
        when(matches.findById(12L)).thenReturn(Optional.of(match));

        service.setResult(leagueId, 12L, "admin@example.com", new CustomResultRequest(2, 1));

        assertEquals(MatchStatusNormalized.FINISHED, match.getStatus());
        assertEquals(home, match.getWinnerTeam());
        assertEquals(2, match.getHomeScore());
        verify(scores).invalidateCompetition(competition.getId());
        verify(matchPointsService).evaluatePredictionsForMatch(match);
    }

    @Test
    void resultCannotUpdateMatchFromAnotherCompetition() {
        when(matches.findById(12L)).thenReturn(Optional.of(Match.builder()
                .competition(Competition.builder().build()).build()));
        assertThrows(BusinessException.class, () -> service.setResult(leagueId, 12L,
                "admin@example.com", new CustomResultRequest(1, 0)));
        verify(scores, never()).invalidateCompetition(any());
    }

    @Test
    void cannotDeleteAFutureMatchIfItWouldReopenAnAlreadyClosedPick() {
        Edition edition = bracketEdition();
        edition.setLockMode(app.porrapp.model.PredictionLockMode.PER_MATCH);
        Match future = Match.builder().id(12L).competition(competition).round("bracket-2").build();
        when(matches.findById(12L)).thenReturn(Optional.of(future));
        when(predictions.existsByEditionLeagueId(leagueId)).thenReturn(true);
        var before = new CustomLockService.LockState(app.porrapp.model.PredictionLockMode.PER_MATCH,
                0, null, java.util.List.of(), java.util.List.of(java.util.List.of(false, false), java.util.List.of(false, true)),
                true, false, null);
        var after = new CustomLockService.LockState(app.porrapp.model.PredictionLockMode.PER_MATCH,
                0, null, java.util.List.of(), java.util.List.of(java.util.List.of(false, false), java.util.List.of(true, false)),
                true, false, null);
        when(lockService.state(edition)).thenReturn(before);
        when(lockService.stateWithoutMatch(edition, 12L)).thenReturn(after);

        assertThrows(BusinessException.class, () -> service.deleteMatch(leagueId, 12L, "admin@example.com"));

        verify(matches, never()).delete(any());
    }

    @Test
    void canDeleteAFutureMatchWhenPreviouslyClosedPicksStayClosed() {
        Edition edition = bracketEdition();
        edition.setLockMode(app.porrapp.model.PredictionLockMode.PER_MATCH);
        Match future = Match.builder().id(12L).competition(competition).round("bracket-2").build();
        when(matches.findById(12L)).thenReturn(Optional.of(future));
        when(predictions.existsByEditionLeagueId(leagueId)).thenReturn(true);
        var state = new CustomLockService.LockState(app.porrapp.model.PredictionLockMode.PER_MATCH,
                0, null, java.util.List.of(), java.util.List.of(java.util.List.of(true, false)), true, false, null);
        when(lockService.state(edition)).thenReturn(state);
        when(lockService.stateWithoutMatch(edition, 12L)).thenReturn(state);

        service.deleteMatch(leagueId, 12L, "admin@example.com");

        verify(matches).delete(future);
    }

    @Test
    void cannotDeleteTheFirstMatchIfItWouldReopenTheWholePrediction() {
        Edition edition = bracketEdition();
        edition.setLockMode(app.porrapp.model.PredictionLockMode.FIRST_MATCH);
        edition.setLockDate(Instant.now().minus(1, ChronoUnit.HOURS));
        Match first = Match.builder().id(12L).competition(competition).round("bracket-2").build();
        when(matches.findById(12L)).thenReturn(Optional.of(first));
        when(predictions.existsByEditionLeagueId(leagueId)).thenReturn(true);
        when(lockService.firstMatchLockWithoutMatch(edition, 12L)).thenReturn(Instant.now().plus(1, ChronoUnit.DAYS));

        assertThrows(BusinessException.class, () -> service.deleteMatch(leagueId, 12L, "admin@example.com"));

        verify(matches, never()).delete(any());
    }

    @Test
    void schedulesAnUndatedBracketMatchAfterPredictionsExist() {
        Edition edition = bracketEdition();
        edition.setLockMode(app.porrapp.model.PredictionLockMode.PER_MATCH);
        Match match = Match.builder().id(12L).competition(competition).round("bracket-1")
                .awayTeam(Team.builder().build()).build();
        when(matches.findById(12L)).thenReturn(Optional.of(match));
        Instant date = Instant.now().plus(2, ChronoUnit.DAYS);

        service.setMatchDate(leagueId, 12L, "admin@example.com", date);

        assertEquals(date, match.getMatchDate());
        verify(scores).invalidateCompetition(competition.getId());
    }

    @Test
    void reschedulingMayReopenAnAlreadyClosedMatch() {
        Edition edition = bracketEdition();
        edition.setLockMode(app.porrapp.model.PredictionLockMode.PER_MATCH);
        Instant originalDate = Instant.now().minus(1, ChronoUnit.HOURS);
        Match match = Match.builder().id(12L).competition(competition).round("bracket-1")
                .awayTeam(Team.builder().build()).matchDate(originalDate).build();
        when(matches.findById(12L)).thenReturn(Optional.of(match));
        Instant newDate = Instant.now().plus(1, ChronoUnit.DAYS);

        service.setMatchDate(leagueId, 12L, "admin@example.com", newDate);

        assertEquals(newDate, match.getMatchDate());
        verify(scores).invalidateCompetition(competition.getId());
    }

    @Test
    void officialLeaguesAlsoChooseHowPredictionsLock() {
        League league = League.builder().adminUser(UserAccount.builder().googleEmail("admin@example.com").build()).build();
        league.setId(8L);
        Competition worlds = Competition.builder().id(19L).externalId("lol.worlds").formatType("TOURNAMENT").build();
        Competition worldCup = Competition.builder().id(2L).externalId("fifa.world").formatType("TOURNAMENT").build();
        Edition worldsEdition = Edition.builder().league(league).competition(worlds)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY).build();
        when(editions.findByLeagueIdAndStatus(8L, "ACTIVE")).thenReturn(Optional.of(worldsEdition));

        service.setLockConfig(8L, "admin@example.com", app.porrapp.model.PredictionLockMode.PER_MATCH, 15, null);
        assertEquals(app.porrapp.model.PredictionLockMode.PER_MATCH, worldsEdition.getLockMode());
        assertEquals(15, worldsEdition.getLockOffsetMinutes());
        assertThrows(BusinessException.class, () -> service.setLockConfig(8L, "other@example.com",
                app.porrapp.model.PredictionLockMode.FIRST_MATCH, 0, null));

        // El Mundial se pronostica entero de una vez: solo fecha fija o primer partido.
        worldsEdition.setCompetition(worldCup);
        assertThrows(BusinessException.class, () -> service.setLockConfig(8L, "admin@example.com",
                app.porrapp.model.PredictionLockMode.PER_ROUND, 0, null));
    }

    @Test
    void matchdayLeaguesLockByMatchDayOrRound() {
        League league = League.builder().adminUser(UserAccount.builder().googleEmail("admin@example.com").build()).build();
        league.setId(9L);
        Competition liga = Competition.builder().id(3L).externalId("esp.1").formatType("LEAGUE").build();
        Edition edition = Edition.builder().league(league).competition(liga)
                .poolFormat(app.porrapp.model.PoolFormat.MATCH_DAY).build();
        when(editions.findByLeagueIdAndStatus(9L, "ACTIVE")).thenReturn(Optional.of(edition));

        service.setLockConfig(9L, "admin@example.com", app.porrapp.model.PredictionLockMode.PER_DAY, 1440, null);
        assertEquals(app.porrapp.model.PredictionLockMode.PER_DAY, edition.getLockMode());
        assertEquals(1440, edition.getLockOffsetMinutes());
        assertThrows(BusinessException.class, () -> service.setLockConfig(9L, "admin@example.com",
                app.porrapp.model.PredictionLockMode.FIRST_MATCH, 0, null));

        // Un cierre posterior puede volver a abrir partidos, igual que en las ligas de cuadro.
        service.setLockConfig(9L, "admin@example.com", app.porrapp.model.PredictionLockMode.PER_MATCH, 0, null);
        assertEquals(app.porrapp.model.PredictionLockMode.PER_MATCH, edition.getLockMode());
        assertEquals(0, edition.getLockOffsetMinutes());

        // Y el cierre por días no existe en las ligas de cuadro.
        Edition bracket = Edition.builder().league(league).competition(liga)
                .poolFormat(app.porrapp.model.PoolFormat.KNOCKOUTS_ONLY).build();
        when(editions.findByLeagueIdAndStatus(9L, "ACTIVE")).thenReturn(Optional.of(bracket));
        assertThrows(BusinessException.class, () -> service.setLockConfig(9L, "admin@example.com",
                app.porrapp.model.PredictionLockMode.PER_DAY, 0, null));
    }
}
