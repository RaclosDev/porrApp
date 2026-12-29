package app.porrapp.service.prediction;

import app.porrapp.config.ApplicationFeaturesConfig;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.dto.SurvivorStatusDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.*;
import app.porrapp.repository.*;
import app.porrapp.scoring.MatchScoringCalculator;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.scoring.DefaultScoringStrategy;
import app.porrapp.service.tournament.OfficialResultsService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.cache.caffeine.CaffeineCache;
import org.springframework.cache.caffeine.CaffeineCacheManager;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/** Modo superviviente: un equipo por jornada, sin repetir, y fuera al primer fallo. */
class SurvivorModeTest {

    private static final Team MADRID = Team.builder().id(1L).name("Real Madrid").build();
    private static final Team BARCA = Team.builder().id(2L).name("Barcelona").build();
    private static final Team BETIS = Team.builder().id(3L).name("Betis").build();
    private static final Team SEVILLA = Team.builder().id(4L).name("Sevilla").build();

    private static Match match(long id, String round, Team home, Team away, Instant date) {
        return Match.builder().id(id).round(round).homeTeam(home).awayTeam(away).matchDate(date)
                .competition(Competition.builder().id(2L).build()).finished(false).build();
    }

    private static Match played(long id, String round, Team home, Team away, int homeGoals, int awayGoals, Instant date) {
        Match match = match(id, round, home, away, date);
        match.setFinished(true);
        match.setHomeScore(homeGoals);
        match.setAwayScore(awayGoals);
        return match;
    }

    private static MatchPrediction pick(Prediction prediction, Match match, String sign) {
        return MatchPrediction.builder().prediction(prediction).match(match).predictionSign(sign).build();
    }

    @Nested
    @DisplayName("Reglas")
    class Rules {
        private final Instant day = Instant.parse("2026-10-01T18:00:00Z");

        @Test
        void winningPickSurvivesAndDrawEliminates() {
            assertEquals(1, SurvivorRules.score("1", 2, 0, MADRID).totalPoints());
            assertEquals(1, SurvivorRules.score("2", 0, 1, BARCA).totalPoints());
            assertEquals(0, SurvivorRules.score("1", 1, 1, MADRID).totalPoints());
            assertEquals(0, SurvivorRules.score("2", 3, 1, BARCA).totalPoints());
        }

        @Test
        void standingCountsRoundsUntilFirstFailureInDateOrder() {
            List<MatchPrediction> picks = List.of(
                    pick(null, played(3, "Jornada 3", BETIS, SEVILLA, 2, 0, day.plus(14, ChronoUnit.DAYS)), "1"),
                    pick(null, played(1, "Jornada 1", MADRID, BETIS, 3, 0, day), "1"),
                    pick(null, played(2, "Jornada 2", BARCA, SEVILLA, 1, 1, day.plus(7, ChronoUnit.DAYS)), "1"));

            SurvivorRules.Standing standing = SurvivorRules.standing(picks);

            assertEquals(1, standing.survived());
            assertTrue(standing.eliminated());
            assertEquals(day.plus(7, ChronoUnit.DAYS), standing.eliminatedAt());
        }

        @Test
        void losingAPostponedMatchKeepsTheRoundsSurvivedMeanwhile() {
            Instant months = day.plus(180, ChronoUnit.DAYS);
            Match postponed = match(1, "Jornada 1", MADRID, BETIS, months);
            Match onTime = played(4, "Jornada 1", SEVILLA, BARCA, 1, 0, day);
            Match second = played(2, "Jornada 2", BARCA, SEVILLA, 2, 0, day.plus(7, ChronoUnit.DAYS));
            Match third = played(3, "Jornada 3", BETIS, SEVILLA, 2, 0, day.plus(14, ChronoUnit.DAYS));
            List<Match> calendar = List.of(postponed, onTime, second, third);
            List<MatchPrediction> later = List.of(pick(null, second, "1"), pick(null, third, "1"));
            List<MatchPrediction> all = List.of(pick(null, postponed, "1"), later.get(0), later.get(1));
            assertEquals(2, SurvivorRules.standing(all, calendar, day.minusSeconds(60), day.plus(20, ChronoUnit.DAYS)).survived());

            postponed.setFinished(true);
            postponed.setHomeScore(0);
            postponed.setAwayScore(1);
            // Con su equipo perdiendo el aplazado, o sin haber elegido en esa jornada.
            for (List<MatchPrediction> picks : List.of(all, later)) {
                SurvivorRules.Standing standing =
                        SurvivorRules.standing(picks, calendar, day.minusSeconds(60), months.plusSeconds(7200));
                assertTrue(standing.eliminated());
                assertEquals("Jornada 1", standing.eliminatedRound());
                assertEquals(months, standing.eliminatedAt());
                assertEquals(2, standing.survived());
            }
        }

        @Test
        void leagueSettingsChangePointsLivesAndDraws() {
            SurvivorRules.Settings settings = new SurvivorRules.Settings(3, 2, true);
            assertEquals(3, SurvivorRules.score("1", 2, 0, MADRID, settings).totalPoints());
            // El empate salva y cuenta como jornada superada.
            assertEquals(3, SurvivorRules.score("1", 1, 1, MADRID, settings).totalPoints());

            List<MatchPrediction> picks = List.of(
                    pick(null, played(1, "Jornada 1", MADRID, BETIS, 1, 1, day), "1"),
                    pick(null, played(2, "Jornada 2", BARCA, SEVILLA, 0, 1, day.plus(7, ChronoUnit.DAYS)), "1"),
                    pick(null, played(3, "Jornada 3", BETIS, SEVILLA, 2, 0, day.plus(14, ChronoUnit.DAYS)), "1"),
                    pick(null, played(4, "Jornada 4", SEVILLA, MADRID, 2, 0, day.plus(21, ChronoUnit.DAYS)), "2"));

            // Con dos vidas, la derrota de la Jornada 2 solo resta una; la de la Jornada 4 elimina.
            SurvivorRules.Standing standing = SurvivorRules.standing(picks, List.of(), null, null, settings);
            assertEquals(2, standing.survived());
            assertTrue(standing.eliminated());
            assertEquals("Jornada 4", standing.eliminatedRound());
            assertEquals(0, standing.livesLeft());

            SurvivorRules.Standing afterThree = SurvivorRules.standing(picks.subList(0, 3), List.of(), null, null, settings);
            assertFalse(afterThree.eliminated());
            assertEquals(1, afterThree.livesLeft());
        }

        @Test
        void livesAndDrawRuleAreValidated() {
            tools.jackson.databind.ObjectMapper json = new tools.jackson.databind.ObjectMapper();
            assertThrows(BusinessException.class, () -> ScoringRuleSet.fromRequest(json.readTree("{\"survivorLives\": 0}")));
            assertThrows(BusinessException.class, () -> ScoringRuleSet.fromRequest(json.readTree("{\"survivorLives\": 11}")));
            assertThrows(BusinessException.class, () -> ScoringRuleSet.fromRequest(json.readTree("{\"survivorDrawSurvives\": 2}")));
            assertEquals(3, ScoringRuleSet.fromRequest(json.readTree("{\"survivorLives\": 3}")).getSurvivorLives());
        }

        @Test
        void leaguesWithoutSurvivorSettingsKeepTheClassicRules() {
            SurvivorRules.Settings settings = SurvivorRules.Settings.of(ScoringRuleSet.fromJson("{\"correctSignPoints\": 3}"));
            assertEquals(SurvivorRules.Settings.DEFAULT, settings);
        }

        @Test
        void unfinishedPicksDoNotDecideAnything() {
            Match live = match(1, "Jornada 1", MADRID, BETIS, day);
            live.setHomeScore(0);
            live.setAwayScore(2);
            live.setStatus(MatchStatusNormalized.LIVE);

            SurvivorRules.Standing standing = SurvivorRules.standing(List.of(pick(null, live, "1")));

            assertEquals(0, standing.survived());
            assertFalse(standing.eliminated());
        }

        @Test
        void aRoundWithoutAPickEliminatesOnceAllItsMatchesHaveStarted() {
            Match j1a = played(1, "Jornada 1", MADRID, BETIS, 2, 0, day);
            Match j2a = match(2, "Jornada 2", BARCA, SEVILLA, day.plus(7, ChronoUnit.DAYS));
            Match j2b = match(3, "Jornada 2", BETIS, MADRID, day.plus(8, ChronoUnit.DAYS));
            List<MatchPrediction> picks = List.of(pick(null, j1a, "1"));
            List<Match> calendar = List.of(j1a, j2a, j2b);
            Instant joined = day.minus(1, ChronoUnit.DAYS);

            // Con un partido de la Jornada 2 aún por empezar, todavía puede elegir.
            SurvivorRules.Standing open = SurvivorRules.standing(picks, calendar, joined, day.plus(7, ChronoUnit.DAYS).plusSeconds(60));
            assertFalse(open.eliminated());
            assertEquals(1, open.survived());

            SurvivorRules.Standing closed = SurvivorRules.standing(picks, calendar, joined, day.plus(8, ChronoUnit.DAYS));
            assertTrue(closed.eliminated());
            assertTrue(closed.missed());
            assertEquals("Jornada 2", closed.eliminatedRound());
            assertEquals(1, closed.survived());
        }

        @ParameterizedTest
        @EnumSource(value = MatchStatusNormalized.class, names = {"CANCELLED", "POSTPONED"})
        void aWholeRoundThatIsNotPlayedCostsNoLife(MatchStatusNormalized status) {
            Match first = match(1, "Jornada 1", MADRID, BETIS, day);
            Match second = match(2, "Jornada 1", BARCA, SEVILLA, day.plusSeconds(7200));
            first.setStatus(status);
            second.setStatus(status);
            Instant joined = day.minus(1, ChronoUnit.DAYS);
            Instant after = day.plus(2, ChronoUnit.DAYS);
            // Ni sin elegir ni con el equipo elegido: no hay resultado que lo decida.
            for (List<MatchPrediction> picks : List.of(List.<MatchPrediction>of(), List.of(pick(null, first, "1")))) {
                SurvivorRules.Standing standing = SurvivorRules.standing(picks, List.of(first, second), joined, after);
                assertFalse(standing.eliminated());
                assertEquals(1, standing.livesLeft());
            }

            // Si uno se juega, no elegir cuesta la vida como siempre; y con fecha nueva, también cuando llega.
            second.setStatus(MatchStatusNormalized.FINISHED);
            assertTrue(SurvivorRules.standing(List.of(), List.of(first, second), joined, after).missed());
            for (Match match : List.of(first, second)) {
                match.setStatus(MatchStatusNormalized.SCHEDULED);
                match.setMatchDate(day.plus(30, ChronoUnit.DAYS));
            }
            assertFalse(SurvivorRules.standing(List.of(), List.of(first, second), joined, after).eliminated());
            assertTrue(SurvivorRules.standing(List.of(), List.of(first, second), joined, day.plus(30, ChronoUnit.DAYS)).missed());
        }

        private Edition closing(PredictionLockMode mode, int offsetMinutes) {
            return Edition.builder().poolFormat(PoolFormat.SURVIVOR).lockMode(mode).lockOffsetMinutes(offsetMinutes)
                    .createdAt(day.minus(60, ChronoUnit.DAYS)).build();
        }

        private SurvivorRules.Standing standing(Edition edition, List<MatchPrediction> picks, List<Match> calendar,
                                                Instant joined, Instant now) {
            return SurvivorRules.standing(picks, calendar, joined, now, SurvivorRules.Settings.DEFAULT,
                    SurvivorRules.locks(edition, calendar));
        }

        @Test
        void aRoundAlreadyClosedByItsMarginWhenJoiningDoesNotCount() {
            Match first = played(1, "Jornada 1", MADRID, BETIS, 2, 0, day);
            Match last = played(2, "Jornada 1", BARCA, SEVILLA, 1, 0, day.plus(3, ChronoUnit.DAYS));
            List<Match> calendar = List.of(first, last);
            Edition edition = closing(PredictionLockMode.PER_ROUND, 1440);
            Instant after = day.plus(4, ChronoUnit.DAYS);

            assertFalse(standing(edition, List.of(), calendar, day.minus(20, ChronoUnit.HOURS), after).eliminated());
            assertTrue(standing(edition, List.of(), calendar, day.minus(25, ChronoUnit.HOURS), after).missed());
        }

        /** Entra con todos los partidos cerrados por el margen y ninguno empezado: no pudo elegir. */
        @Test
        void aRoundClosedMatchByMatchByItsMarginWhenJoiningDoesNotCount() {
            Match first = match(1, "Jornada 1", MADRID, BETIS, day);
            Match last = match(2, "Jornada 1", BARCA, SEVILLA, day.plus(3, ChronoUnit.HOURS));
            List<Match> calendar = List.of(first, last);
            Edition edition = closing(PredictionLockMode.PER_MATCH, 1440);
            Instant after = day.plus(1, ChronoUnit.DAYS);

            assertFalse(standing(edition, List.of(), calendar, day.minus(20, ChronoUnit.HOURS), after).eliminated());
            // Quien ya estaba cae al cerrarse el último, y no antes.
            Instant joined = day.minus(25, ChronoUnit.HOURS);
            assertFalse(standing(edition, List.of(), calendar, joined, day.minus(22, ChronoUnit.HOURS)).eliminated());
            assertTrue(standing(edition, List.of(), calendar, joined, day.minus(21, ChronoUnit.HOURS)).missed());
        }

        @Test
        void aClosedRoundWithoutAPickCostsItsLifeWithoutWaitingForAPostponedMatch() {
            Match first = played(1, "Jornada 1", MADRID, BETIS, 2, 0, day);
            Match late = match(2, "Jornada 1", BARCA, SEVILLA, day.plus(1, ChronoUnit.DAYS));
            late.moveByProvider(day.plus(60, ChronoUnit.DAYS), day.plus(6, ChronoUnit.HOURS));
            Match next = played(3, "Jornada 2", MADRID, SEVILLA, 2, 0, day.plus(7, ChronoUnit.DAYS));
            List<Match> calendar = List.of(first, late, next);
            List<MatchPrediction> picks = List.of(pick(null, next, "1"));
            Instant joined = day.minus(9, ChronoUnit.DAYS);
            Instant after = day.plus(8, ChronoUnit.DAYS);

            Edition perRound = closing(PredictionLockMode.PER_ROUND, 0);
            assertFalse(standing(perRound, picks, calendar, joined, day.minusSeconds(1)).eliminated());
            SurvivorRules.Standing out = standing(perRound, picks, calendar, joined, after);
            assertTrue(out.missed());
            assertEquals("Jornada 1", out.eliminatedRound());
            assertEquals(0, out.survived());

            // Por días o por partidos, el aplazado aún se puede elegir.
            for (PredictionLockMode mode : List.of(PredictionLockMode.PER_DAY, PredictionLockMode.PER_MATCH)) {
                assertEquals(1, standing(closing(mode, 0), picks, calendar, joined, after).survived());
                assertFalse(standing(closing(mode, 0), picks, calendar, joined, after).eliminated());
            }

            // Cancelado ya no se puede elegir: por días, la jornada acaba con el último que quedaba.
            Match waiting = match(2, "Jornada 1", BARCA, SEVILLA, day.plus(30, ChronoUnit.DAYS));
            waiting.setStatus(MatchStatusNormalized.CANCELLED);
            assertTrue(standing(closing(PredictionLockMode.PER_DAY, 0), picks, List.of(first, waiting, next), joined, after)
                    .missed());
        }

        @Test
        void aRoundClosedLongBeforeStartingStillLetsThePreviousOneCount() {
            Match j1 = played(1, "Jornada 1", MADRID, BETIS, 2, 0, day);
            Match j2 = match(2, "Jornada 2", BARCA, SEVILLA, day.plus(7, ChronoUnit.DAYS));
            SurvivorRules.Standing out = standing(closing(PredictionLockMode.PER_ROUND, 10 * 1440),
                    List.of(pick(null, j1, "1")), List.of(j1, j2), day.minus(30, ChronoUnit.DAYS), day.plus(1, ChronoUnit.DAYS));

            assertTrue(out.eliminated());
            assertEquals("Jornada 2", out.eliminatedRound());
            assertEquals(1, out.survived());
        }

        @Test
        void aRoundSpentBeforeLeavingCostsOneLifeEvenIfPickedAgain() {
            Match j1 = played(1, "Jornada 1", MADRID, BETIS, 0, 2, day);
            Match j2 = played(2, "Jornada 2", BARCA, SEVILLA, 2, 0, day.plus(7, ChronoUnit.DAYS));
            var spent = List.of(new app.porrapp.model.SurvivorSpentLife(
                    new app.porrapp.model.SurvivorSpentLife.Key(10L, 1L, "Jornada 1"), day, false, false));
            List<MatchPrediction> picks = List.of(pick(null, j1, "1"), pick(null, j2, "1"));

            SurvivorRules.Standing two = SurvivorRules.standing(picks, List.of(j1, j2), day.minusSeconds(60),
                    day.plus(8, ChronoUnit.DAYS), new SurvivorRules.Settings(1, 2, false), null, spent);
            assertEquals(1, two.livesLeft());
            assertEquals(1, two.survived());

            SurvivorRules.Standing one = SurvivorRules.standing(picks, List.of(j1, j2), day.minusSeconds(60),
                    day.plus(8, ChronoUnit.DAYS), SurvivorRules.Settings.DEFAULT, null, spent);
            assertTrue(one.eliminated());
            assertEquals("Jornada 1", one.eliminatedRound());
            assertEquals(0, one.survived());
        }

        @Test
        void roundsThatStartedBeforeJoiningDoNotCount() {
            Match j1 = played(1, "Jornada 1", MADRID, BETIS, 2, 0, day);
            Match j2 = match(2, "Jornada 2", BARCA, SEVILLA, day.plus(7, ChronoUnit.DAYS));

            SurvivorRules.Standing standing = SurvivorRules.standing(List.of(), List.of(j1, j2),
                    day.plus(1, ChronoUnit.DAYS), day.plus(3, ChronoUnit.DAYS));

            assertFalse(standing.eliminated());
        }
    }

    @Nested
    @DisplayName("Guardar elecciones")
    @ExtendWith(MockitoExtension.class)
    @MockitoSettings(strictness = Strictness.LENIENT)
    class Saving {
        @Mock MatchRepository matchRepository;
        @Mock MatchPredictionRepository matchPredictionRepository;
        @Mock PredictionRepository predictionRepository;
        @Mock UserAccountRepository userAccountRepository;
        @Mock EditionRepository editionRepository;
        @Mock MembershipRepository membershipRepository;
        @Mock MatchScoringCalculator matchScoringCalculator;
        @Mock ScoreInvalidationService scoreInvalidationService;
        @Mock ReopeningGuard reopeningGuard;
        @Mock app.porrapp.repository.SurvivorSpentLifeRepository spentLifeRepository;
        @InjectMocks MatchPredictionService service;

        private final Instant soon = Instant.now().plus(2, ChronoUnit.DAYS);
        private Prediction prediction;
        private Match round5;
        private Match otherRound5;

        @BeforeEach
        void setUp() {
            UserAccount user = UserAccount.builder().id(1L).googleEmail("p@test.com").participantName("P").build();
            Edition edition = Edition.builder().id(100L).league(League.builder().id(10L).build())
                    .competition(Competition.builder().id(2L).build()).status("ACTIVE")
                    .poolFormat(PoolFormat.SURVIVOR)
                    .scoringRulesJson(ScoringRuleSet.defaults().toJson()).build();
            prediction = Prediction.builder().id(50L).user(user).edition(edition).build();
            round5 = match(501, "Jornada 5", MADRID, BETIS, soon);
            otherRound5 = match(502, "Jornada 5", BARCA, SEVILLA, soon.plus(1, ChronoUnit.HOURS));

            when(userAccountRepository.findByGoogleEmail("p@test.com")).thenReturn(Optional.of(user));
            when(membershipRepository.existsById(any())).thenReturn(true);
            when(editionRepository.findByLeagueIdAndStatus(10L, "ACTIVE")).thenReturn(Optional.of(edition));
            when(predictionRepository.findByUserGoogleEmailAndEditionLeagueId("p@test.com", 10L))
                    .thenReturn(Optional.of(prediction));
            when(matchRepository.findAllById(any())).thenAnswer(invocation -> {
                Iterable<Long> ids = invocation.getArgument(0);
                List<Long> list = new java.util.ArrayList<>();
                ids.forEach(list::add);
                return java.util.stream.Stream.of(round5, otherRound5).filter(m -> list.contains(m.getId())).toList();
            });
        }

        private int save(long matchId, String sign) {
            return service.saveMatchdayPredictions("p@test.com", 10L,
                    List.of(MatchPredictionItemDTO.builder().matchId(matchId).sign(sign).build()));
        }

        private void existing(MatchPrediction... picks) {
            when(matchPredictionRepository.findWithMatchByPredictionIdIn(List.of(50L))).thenReturn(List.of(picks));
        }

        @Test
        void savesAWinnerPick() {
            existing();

            assertEquals(1, save(501, "1"));

            @SuppressWarnings("unchecked")
            ArgumentCaptor<java.util.Collection<MatchPrediction>> saved =
                    (ArgumentCaptor<java.util.Collection<MatchPrediction>>) (ArgumentCaptor<?>)
                            ArgumentCaptor.forClass(java.util.Collection.class);
            verify(matchPredictionRepository).insertAll(saved.capture());
            MatchPrediction written = saved.getValue().iterator().next();
            assertEquals("1", written.getPredictionSign());
            assertNull(written.getHomeScore());
        }

        @Test
        void rejectsDrawAndScores() {
            existing();

            assertThrows(BusinessException.class, () -> save(501, "X"));
            assertThrows(BusinessException.class, () -> service.saveMatchdayPredictions("p@test.com", 10L,
                    List.of(MatchPredictionItemDTO.builder().matchId(501L).homeScore(2).awayScore(0).build())));
        }

        @Test
        void rejectsATeamAlreadyUsedInAnotherRound() {
            Match round4 = played(401, "Jornada 4", BETIS, MADRID, 0, 2, Instant.now().minus(5, ChronoUnit.DAYS));
            existing(pick(prediction, round4, "2"));

            BusinessException error = assertThrows(BusinessException.class, () -> save(501, "1"));
            assertTrue(error.getMessage().contains("Real Madrid"));
            assertTrue(error.getMessage().endsWith(" en Jornada 4."), error.getMessage());
            verify(matchPredictionRepository, never()).save(any());
        }

        @Test
        void aCancelledPickStillClosesItsRound() {
            Match cancelled = match(503, "Jornada 5", BARCA, SEVILLA, soon);
            cancelled.setStatus(MatchStatusNormalized.CANCELLED);
            existing(pick(prediction, cancelled, "1"));

            BusinessException error = assertThrows(BusinessException.class, () -> save(501, "1"));
            assertTrue(error.getMessage().contains("ya está cerrada"), error.getMessage());
        }

        @Test
        void aTeamFreedInTheSameRequestCanBeUsedWhateverTheOrder() {
            Match round6 = match(601, "Jornada 6", MADRID, SEVILLA, soon.plus(7, ChronoUnit.DAYS));
            doReturn(List.of(round5, round6)).when(matchRepository).findAllById(any());
            // Madrid estaba en la Jornada 6: pasa a la 5 y en la 6 entra el Sevilla.
            MatchPrediction saved = pick(prediction, round6, "1");
            existing(saved);
            when(matchPredictionRepository.findByPredictionIdAndMatchIdIn(any(), any())).thenReturn(List.of(saved));

            assertEquals(2, service.saveMatchdayPredictions("p@test.com", 10L, List.of(
                    MatchPredictionItemDTO.builder().matchId(501L).sign("1").build(),
                    MatchPredictionItemDTO.builder().matchId(601L).sign("2").build())));

            // Pero el mismo equipo en las dos sigue sin valer.
            saved.setPredictionSign("1");
            existing(saved);
            assertThrows(BusinessException.class, () -> service.saveMatchdayPredictions("p@test.com", 10L, List.of(
                    MatchPredictionItemDTO.builder().matchId(501L).sign("1").build(),
                    MatchPredictionItemDTO.builder().matchId(601L).sign("1").build())));
        }

        @Test
        void aTeamWhoseMatchWasCancelledCanBePickedAgain() {
            Match cancelled = match(401, "Jornada 4", BETIS, MADRID, Instant.now().minus(5, ChronoUnit.DAYS));
            cancelled.setStatus(MatchStatusNormalized.CANCELLED);
            existing(pick(prediction, cancelled, "2"));

            assertEquals(1, save(501, "1"));
            assertTrue(service.getSurvivorStatus("p@test.com", 10L).picks().get(0).cancelled());
        }

        @Test
        void inTheNflTheRepeatedTeamMessageSpeaksOfWeeks() {
            Match week4 = played(401, "Semana 4", BETIS, MADRID, 0, 2, Instant.now().minus(5, ChronoUnit.DAYS));
            existing(pick(prediction, week4, "2"));

            BusinessException error = assertThrows(BusinessException.class, () -> save(501, "1"));
            assertTrue(error.getMessage().endsWith(" en la Semana 4."), error.getMessage());
        }

        @Test
        void choosingAnotherMatchOfTheSameRoundReplacesTheOpenPick() {
            MatchPrediction previous = pick(prediction, otherRound5, "1");
            existing(previous);

            assertEquals(1, save(501, "1"));

            verify(matchPredictionRepository).delete(previous);
        }

        @Test
        void aClosedPickOfTheRoundCannotBeReplaced() {
            Match started = match(503, "Jornada 5", BARCA, SEVILLA, Instant.now().minus(10, ChronoUnit.MINUTES));
            existing(pick(prediction, started, "1"));

            assertThrows(BusinessException.class, () -> save(501, "1"));
            verify(matchPredictionRepository, never()).delete(any());
        }

        @Test
        void anEliminatedPlayerCannotPickAgain() {
            existing(pick(prediction, played(401, "Jornada 4", BETIS, MADRID, 1, 1,
                    Instant.now().minus(5, ChronoUnit.DAYS)), "2"));

            assertThrows(BusinessException.class, () -> save(501, "1"));
        }

        @Test
        void statusListsPicksAndUsedTeams() {
            existing(pick(prediction, played(401, "Jornada 4", BETIS, MADRID, 0, 2,
                    Instant.now().minus(5, ChronoUnit.DAYS)), "2"), pick(prediction, round5, "1"));

            SurvivorStatusDTO status = service.getSurvivorStatus("p@test.com", 10L);

            assertFalse(status.eliminated());
            assertEquals(1, status.survived());
            assertEquals(List.of("WON", "PENDING"), status.picks().stream().map(SurvivorStatusDTO.Pick::result).toList());
            assertEquals(List.of(1L, 1L), status.picks().stream().map(SurvivorStatusDTO.Pick::teamId).toList());
        }

        @Test
        void anotherMembersStatusHidesPicksOfOpenMatches() {
            existing(pick(prediction, played(401, "Jornada 4", BETIS, MADRID, 0, 2,
                    Instant.now().minus(5, ChronoUnit.DAYS)), "2"), pick(prediction, round5, "2"));
            when(predictionRepository.findByUserIdAndEditionLeagueId(9L, 10L)).thenReturn(Optional.of(prediction));

            SurvivorStatusDTO status = service.getMemberSurvivorStatus("p@test.com", 10L, 9L);

            assertEquals(1, status.survived());
            assertEquals(List.of(401L), status.picks().stream().map(SurvivorStatusDTO.Pick::matchId).toList());
        }

        @Test
        void anotherMembersStatusNeedsToBelongToTheLeague() {
            when(membershipRepository.existsById(new Membership.MembershipId(1L, 10L))).thenReturn(false);

            assertThrows(BusinessException.class, () -> service.getMemberSurvivorStatus("p@test.com", 10L, 9L));
        }

        @Test
        void aWinAfterBeingEliminatedDoesNotSaySurvived() {
            Instant now = Instant.now();
            Match lost = played(401, "Jornada 4", BETIS, MADRID, 0, 2, now.minus(9, ChronoUnit.DAYS));
            Match late = played(402, "Jornada 5", BARCA, SEVILLA, 2, 0, now.minus(2, ChronoUnit.DAYS));
            MatchPrediction lostPick = pick(prediction, lost, "1");
            MatchPrediction latePick = pick(prediction, late, "1");
            existing(lostPick, latePick);
            when(matchRepository.findByCompetitionId(2L)).thenReturn(List.of(lost, late));
            when(matchRepository.findByCompetitionIdOrderByMatchDateAsc(2L)).thenReturn(List.of(lost, late));
            when(matchPredictionRepository.findByPredictionIdAndMatchIdIn(eq(50L), any()))
                    .thenReturn(List.of(lostPick, latePick));

            var fixtures = service.getMatchdayFixtures("p@test.com", 10L, null);

            assertEquals("Betis no gana: eliminado", fixtures.get(0).getScoringDetails());
            assertEquals("Ya estabas eliminado", fixtures.get(1).getScoringDetails());
            assertEquals(0, fixtures.get(1).getPointsAwarded());
        }

        @Test
        void skippingAClosedRoundEliminatesAndBlocksNewPicks() {
            Match missed = match(401, "Jornada 4", BETIS, MADRID, Instant.now().minus(5, ChronoUnit.DAYS));
            when(matchRepository.findByCompetitionId(2L)).thenReturn(List.of(missed, round5, otherRound5));
            when(membershipRepository.findById(any())).thenReturn(Optional.of(Membership.builder()
                    .joinedAt(Instant.now().minus(30, ChronoUnit.DAYS)).build()));
            existing();

            SurvivorStatusDTO status = service.getSurvivorStatus("p@test.com", 10L);

            assertTrue(status.eliminated());
            assertTrue(status.missed());
            assertEquals("Jornada 4", status.eliminatedRound());
            assertThrows(BusinessException.class, () -> save(501, "1"));
        }
    }

    @Nested
    @DisplayName("Clasificación")
    @ExtendWith(MockitoExtension.class)
    @MockitoSettings(strictness = Strictness.LENIENT)
    class Leaderboard {
        @Mock PredictionRepository predictionRepository;
        @Mock OfficialResultsService officialResultsService;
        @Mock TopScorerService topScorerService;
        @Mock MatchRepository matchRepository;
        @Mock MatchPredictionRepository matchPredictionRepository;
        @Mock MembershipRepository membershipRepository;
        @Mock EditionRepository editionRepository;
        @Spy DefaultScoringStrategy scoringStrategy = new DefaultScoringStrategy();
        @Mock app.porrapp.repository.SurvivorSpentLifeRepository spentLifeRepository;
        LeaderboardService leaderboardService;

        @BeforeEach
        void createService() {
            leaderboardService = new LeaderboardService(predictionRepository, matchRepository, matchPredictionRepository,
                    membershipRepository, editionRepository, new PredictionScorer(topScorerService, matchRepository,
                    officialResultsService, scoringStrategy, membershipRepository, null, null, null, null,
                    spentLifeRepository), spentLifeRepository);
        }

        @Test
        void aliveBeatsEliminatedWithTheSamePointsAndEliminationIsStored() {
            Instant day = Instant.parse("2026-10-01T18:00:00Z");
            Edition edition = Edition.builder().poolFormat(PoolFormat.SURVIVOR)
                    .competition(Competition.builder().externalId("esp.1").build()).build();
            Prediction alive = Prediction.builder().id(1L).edition(edition)
                    .user(UserAccount.builder().id(11L).participantName("Ana").build()).build();
            Prediction out = Prediction.builder().id(2L).edition(edition)
                    .user(UserAccount.builder().id(12L).participantName("Bea").build()).build();
            Match j1 = played(1, "Jornada 1", MADRID, BETIS, 2, 0, day);
            Match j2 = played(2, "Jornada 2", BARCA, SEVILLA, 0, 1, day.plus(7, ChronoUnit.DAYS));

            when(predictionRepository.findByEditionLeagueIdWithUserAndEdition(10L)).thenReturn(List.of(out, alive));
            when(matchPredictionRepository.findWithMatchByPredictionIdIn(any())).thenReturn(List.of(
                    pick(alive, j1, "1"),
                    pick(out, j1, "1"), pick(out, j2, "1")));
            when(officialResultsService.current(org.mockito.ArgumentMatchers.any())).thenReturn(new OfficialResultsService.OfficialResults(
                    new PredictionDataDTO(), Collections.emptyMap(), Collections.emptyMap(), List.of(),
                    List.of(), List.of(), List.of(), List.of(), null));

            List<ParticipantScoreDTO> board = leaderboardService.getLeaderboard(10L);

            assertEquals(List.of("Ana", "Bea"), board.stream().map(ParticipantScoreDTO::getName).toList());
            assertEquals(List.of(1, 1), board.stream().map(ParticipantScoreDTO::getTotal).toList());
            assertFalse(board.get(0).isEliminated());
            assertTrue(board.get(1).isEliminated());
            verify(predictionRepository).saveSurvivorEliminated(2L, 0L, true);
            verify(predictionRepository).saveSurvivorEliminated(1L, 0L, false);
            verify(predictionRepository, times(2)).saveSurvivorEliminated(any(), anyLong(), anyBoolean());
            verify(predictionRepository).saveCalculatedScore(eq(2L), eq(0L), eq(1), any(), any(), any(), any(), any(),
                    any(), any(), eq(1), any(), any());
        }

        /** Guardada, la clasificación caduca en el siguiente cierre: tras él, quien no eligió sale ya eliminado. */
        @Test
        void aCachedSurvivorLeaderboardLastsUntilTheNextLock() {
            Duration usual = Duration.ofMinutes(10);
            Instant lock = Instant.now().plus(3, ChronoUnit.MINUTES).truncatedTo(ChronoUnit.MILLIS);
            Edition edition = Edition.builder().poolFormat(PoolFormat.SURVIVOR).lockMode(PredictionLockMode.PER_ROUND)
                    .league(League.builder().id(10L).build())
                    .competition(Competition.builder().id(2L).externalId("esp.1").build()).build();
            when(matchRepository.findByCompetitionId(2L)).thenReturn(List.of(
                    match(1, "Jornada 1", MADRID, BETIS, lock),
                    match(2, "Jornada 2", BARCA, SEVILLA, lock.plus(7, ChronoUnit.DAYS))));
            UserAccount ana = UserAccount.builder().id(11L).participantName("Ana").build();
            when(membershipRepository.findByLeagueId(10L)).thenReturn(List.of(Membership.builder().user(ana)
                    .joinedAt(lock.minus(30, ChronoUnit.DAYS)).build()));
            when(editionRepository.findByLeagueIdAndStatus(10L, "ACTIVE")).thenReturn(Optional.of(edition));

            // Sin haber elegido nunca, y con una elección ya puntuada.
            Prediction saved = Prediction.builder().id(1L).edition(edition).user(ana).build();
            for (List<Prediction> predictions : List.of(List.<Prediction>of(), List.of(saved))) {
                when(predictionRepository.findByEditionLeagueIdWithUserAndEdition(10L)).thenReturn(predictions);
                when(matchPredictionRepository.findWithMatchByPredictionIdIn(any())).thenReturn(List.of(
                        pick(saved, played(3, "Jornada 0", MADRID, BETIS, 2, 0, lock.minus(7, ChronoUnit.DAYS)), "1")));
                List<ParticipantScoreDTO> board = leaderboardService.getLeaderboard(10L);
                assertEquals(1, board.size());
                assertEquals(Duration.ofMinutes(2), LeaderboardService.cacheFor(board, usual, lock.minusSeconds(120)));
                assertEquals(usual, LeaderboardService.cacheFor(board, usual, lock.minusSeconds(3600)));
                assertEquals(Duration.ZERO, LeaderboardService.cacheFor(board, usual, lock.plusSeconds(1)));

                CaffeineCacheManager caches = new CaffeineCacheManager();
                new ApplicationFeaturesConfig().leaderboardCache().customize(caches);
                caches.getCache("leaderboard").put(10L, board);
                Duration kept = ((CaffeineCache) caches.getCache("leaderboard")).getNativeCache().policy()
                        .expireVariably().orElseThrow().getExpiresAfter(10L).orElseThrow();
                assertTrue(kept.compareTo(Duration.ofMinutes(3)) <= 0, kept.toString());
            }

            // Las demás ligas, como siempre.
            edition.setPoolFormat(PoolFormat.MATCH_DAY);
            assertEquals(usual, LeaderboardService.cacheFor(leaderboardService.getLeaderboard(10L), usual, lock));
        }

        /** Con margen, la jornada se cierra sin que empiece ningún partido que invalide los puntos guardados. */
        @ParameterizedTest
        @EnumSource(value = PredictionLockMode.class, names = {"PER_ROUND", "PER_MATCH"})
        void aSavedScoreDoesNotHideALifeLostWhenItsRoundCloses(PredictionLockMode mode) {
            Edition edition = Edition.builder().poolFormat(PoolFormat.SURVIVOR).lockMode(mode)
                    .lockOffsetMinutes(1440).competition(Competition.builder().id(2L).externalId("esp.1").build()).build();
            Instant now = Instant.now();
            Prediction saved = Prediction.builder().id(1L).edition(edition).createdAt(now.minus(30, ChronoUnit.DAYS))
                    .scoreCalculatedAt(now.minus(1, ChronoUnit.HOURS))
                    .user(UserAccount.builder().id(11L).participantName("Ana").build()).build();
            Match j1 = played(1, "Jornada 1", MADRID, BETIS, 2, 0, now.minus(7, ChronoUnit.DAYS));
            when(predictionRepository.findByEditionLeagueIdWithUserAndEdition(10L)).thenReturn(List.of(saved));
            when(matchRepository.findByCompetitionId(2L)).thenReturn(List.of(j1,
                    match(2, "Jornada 2", BARCA, SEVILLA, now.plus(5, ChronoUnit.HOURS))));
            when(matchPredictionRepository.findWithMatchByPredictionIdIn(any())).thenReturn(List.of(pick(saved, j1, "1")));

            ParticipantScoreDTO row = leaderboardService.getLeaderboard(10L).get(0);

            assertTrue(row.isEliminated());
            assertEquals(1, row.getTotal());
        }

        @Test
        void aMemberWhoNeverPickedFallsAfterAClosedRound() {
            Edition edition = Edition.builder().poolFormat(PoolFormat.SURVIVOR).league(League.builder().id(10L).build())
                    .competition(Competition.builder().id(2L).externalId("esp.1").build()).build();
            UserAccount carla = UserAccount.builder().id(13L).participantName("Carla").build();
            when(predictionRepository.findByEditionLeagueIdWithUserAndEdition(10L)).thenReturn(List.of());
            when(editionRepository.findByLeagueIdAndStatus(10L, "ACTIVE")).thenReturn(Optional.of(edition));
            when(membershipRepository.findByLeagueId(10L)).thenReturn(List.of(Membership.builder()
                    .user(carla).joinedAt(Instant.now().minus(30, ChronoUnit.DAYS)).build()));
            when(matchRepository.findByCompetitionId(2L)).thenReturn(List.of(
                    played(1, "Jornada 1", MADRID, BETIS, 2, 0, Instant.now().minus(7, ChronoUnit.DAYS))));

            List<ParticipantScoreDTO> board = leaderboardService.getLeaderboard(10L);

            assertEquals("Carla", board.get(0).getName());
            assertTrue(board.get(0).isEliminated());
        }

        @Test
        void membersAreReadOnceAndEachOneCountsSinceJoining() {
            Edition edition = Edition.builder().poolFormat(PoolFormat.SURVIVOR).league(League.builder().id(10L).build())
                    .competition(Competition.builder().id(2L).externalId("esp.1").build()).build();
            Instant now = Instant.now();
            when(membershipRepository.findByLeagueId(10L)).thenReturn(List.of(
                    Membership.builder().user(UserAccount.builder().id(1L).build())
                            .joinedAt(now.minus(30, ChronoUnit.DAYS)).build(),
                    Membership.builder().user(UserAccount.builder().id(2L).build())
                            .joinedAt(now.minus(1, ChronoUnit.DAYS)).build()));
            when(matchRepository.findByCompetitionId(2L)).thenReturn(List.of(
                    played(1, "Jornada 1", MADRID, BETIS, 2, 0, now.minus(7, ChronoUnit.DAYS))));
            SurvivorStandings standings = new SurvivorStandings(matchRepository, membershipRepository,
                    org.mockito.Mockito.mock(app.porrapp.repository.SurvivorSpentLifeRepository.class));

            assertTrue(standings.of(edition, 1L, null, List.of()).eliminated());
            assertFalse(standings.of(edition, 2L, null, List.of()).eliminated());
            // Ya no está en la liga: cuenta desde que hizo su porra.
            assertFalse(standings.of(edition, 3L, now, List.of()).eliminated());
            verify(membershipRepository, times(1)).findByLeagueId(10L);
            verify(membershipRepository, never()).findById(any());
        }
    }
}
