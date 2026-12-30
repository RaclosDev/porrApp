package app.porrapp.service.league;

import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.dto.LeagueSummaryDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PredictionRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anySet;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class LeagueSummaryServiceTest {

    private static final String EMAIL = "ana@test.com";

    @Mock private LeagueService leagueService;
    @Mock private LeaderboardService leaderboardService;
    @Mock private app.porrapp.repository.UserAccountRepository userAccountRepository;
    @Mock private EditionRepository editionRepository;
    @Mock private MatchRepository matchRepository;
    @Mock private PredictionRepository predictionRepository;
    @Mock private MatchPredictionRepository matchPredictionRepository;
    @Mock private app.porrapp.repository.MatchDateChangeRepository matchDateChangeRepository;
    @Mock private LeagueClosure leagueClosure;
    @Mock private app.porrapp.service.prediction.SeasonStandingsService seasonStandingsService;

    @Mock private app.porrapp.repository.PokerSessionRepository pokerSessionRepository;
    @Mock private app.porrapp.repository.SurvivorLeftPickRepository leftPickRepository;

    @Mock private org.springframework.transaction.PlatformTransactionManager transactions;

    @InjectMocks private LeagueSummaryService service;

    @Test
    @DisplayName("Una liga de póker enseña el torneo en juego o el próximo, sin una consulta por liga")
    void showsTheNextPokerTournament() {
        League first = League.builder().id(1L).kind(League.KIND_POKER).build();
        League second = League.builder().id(2L).kind(League.KIND_POKER).build();
        League empty = League.builder().id(3L).kind(League.KIND_POKER).build();
        java.time.LocalDate day = java.time.LocalDate.of(2027, 1, 5);
        java.time.LocalTime nine = java.time.LocalTime.of(21, 0);
        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(first, second, empty));
        when(pokerSessionRepository.findUpcoming(eq(List.of(1L, 2L, 3L)), any())).thenReturn(List.of(
                new Object[]{1L, day, null, 5L}, new Object[]{1L, day.plusDays(7), nine, null},
                new Object[]{2L, day, nine, null}));

        assertThat(service.summaries(EMAIL)).extracting(LeagueSummaryDTO::nextPoker).containsExactly(
                new LeagueSummaryDTO.NextPoker(day, null, true),
                new LeagueSummaryDTO.NextPoker(day, nine, false), null);
    }

    @Test
    @DisplayName("El torneo de póker de hoy se busca con el día de quien mira, no con el de Madrid")
    void theDayOfThePokerTournamentIsTheOneOfTheViewer() {
        String far = "Pacific/Pago_Pago";
        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(League.builder().id(1L).kind(League.KIND_POKER).build()));
        when(userAccountRepository.findByGoogleEmail(EMAIL)).thenReturn(java.util.Optional.of(
                app.porrapp.model.UserAccount.builder().id(1L).timeZone(far).build()));
        java.time.ZoneId zone = java.time.ZoneId.of(far);
        java.time.LocalDate before = java.time.LocalDate.now(zone);

        service.summaries(EMAIL);

        var day = org.mockito.ArgumentCaptor.forClass(java.time.LocalDate.class);
        org.mockito.Mockito.verify(pokerSessionRepository).findUpcoming(eq(List.of(1L)), day.capture());
        assertThat(day.getValue()).isBetween(before, java.time.LocalDate.now(zone));
    }

    private static ParticipantScoreDTO row(long predictionId, int total) {
        return ParticipantScoreDTO.builder().id(predictionId).total(total).build();
    }

    private static Match match(long id, Instant date, Competition competition) {
        return Match.builder().id(id).matchDate(date).competition(competition)
                .homeTeam(Team.builder().name("Local " + id).build())
                .awayTeam(Team.builder().name("Visitante " + id).build())
                .build();
    }

    @Test
    @DisplayName("Da la posición con empates, los puntos y los partidos abiertos sin predicción")
    void summarisesRankPointsAndPendingPredictions() {
        League league = League.builder().id(7L).name("Liga").build();
        Competition competition = Competition.builder().id(3L).build();
        Edition edition = Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.MATCH_DAY).status("ACTIVE").build();
        Prediction mine = Prediction.builder().id(21L).edition(edition).build();
        Instant soon = Instant.now().plus(Duration.ofDays(2));

        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(league));
        when(editionRepository.findByLeagueIdInAndStatus(List.of(7L), "ACTIVE")).thenReturn(List.of(edition));
        when(predictionRepository.findByUserGoogleEmailAndLeagueIdIn(eq(EMAIL), anyCollection()))
                .thenReturn(List.of(mine));
        when(leaderboardService.getLeaderboard(7L)).thenReturn(List.of(row(20L, 50), row(22L, 30), row(21L, 30)));
        when(matchRepository.findUnfinishedStartingBetweenIn(anyCollection(), any(), any()))
                .thenReturn(List.of(match(1L, soon, competition), match(2L, soon, competition),
                        match(3L, soon, competition)));
        when(matchPredictionRepository.findAnsweredPairs(anyCollection(), anyCollection()))
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, 1L}));

        List<LeagueSummaryDTO> result = service.summaries(EMAIL);

        assertThat(result).containsExactly(new LeagueSummaryDTO(7L, 2, 30, 3, 2, false, false, null, soon));
    }

    @Test
    @DisplayName("Solo avisa de la jornada en curso, aunque la siguiente empiece dentro de la semana")
    void countsOnlyTheCurrentMatchday() {
        League league = League.builder().id(6L).name("Tebas League").build();
        Competition competition = Competition.builder().id(4L).build();
        Edition edition = Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.MATCH_DAY).status("ACTIVE").build();
        Instant now = Instant.now();
        Match live = match(1L, now.minus(Duration.ofMinutes(30)), competition);
        live.setRound("Jornada 13");
        live.setStatus(MatchStatusNormalized.LIVE);
        Match tomorrow = match(2L, now.plus(Duration.ofDays(1)), competition);
        tomorrow.setRound("Jornada 13");
        Match postponed = match(3L, now.plus(Duration.ofDays(2)), competition);
        postponed.setRound("Jornada 11");
        Match nextRound = match(4L, now.plus(Duration.ofDays(6)), competition);
        nextRound.setRound("Jornada 14");

        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(league));
        when(editionRepository.findByLeagueIdInAndStatus(List.of(6L), "ACTIVE")).thenReturn(List.of(edition));
        when(predictionRepository.findByUserGoogleEmailAndLeagueIdIn(eq(EMAIL), anyCollection()))
                .thenReturn(List.of());
        when(leaderboardService.getLeaderboard(6L)).thenReturn(List.of());
        when(matchRepository.findUnfinishedStartingBetweenIn(anyCollection(), any(), any()))
                .thenReturn(List.of(live, tomorrow, postponed, nextRound));

        // La 13 sigue en juego: cuentan el de mañana y el aplazado de la 11, no el de la 14.
        assertThat(service.summaries(EMAIL).get(0).pendingPredictions()).isEqualTo(2);
    }

    @Test
    @DisplayName("Con cierre por jornada cuenta los partidos que se cierran esta semana, aunque se jueguen después")
    void perRoundCountsWhatLocksThisWeek() {
        League league = League.builder().id(9L).name("NFL").build();
        Competition competition = Competition.builder().id(14L).externalId("nfl").build();
        Edition edition = Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.MATCH_DAY).lockMode(PredictionLockMode.PER_ROUND).lockOffsetMinutes(0)
                .status("ACTIVE").build();
        Instant now = Instant.now();
        Match thursday = match(1L, now.plus(Duration.ofDays(5)), competition);
        thursday.setRound("Semana 10");
        Match monday = match(2L, now.plus(Duration.ofDays(9)), competition);
        monday.setRound("Semana 10");
        Match later = match(3L, now.plus(Duration.ofDays(12)), competition);
        later.setRound("Semana 11");

        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(league));
        when(editionRepository.findByLeagueIdInAndStatus(List.of(9L), "ACTIVE")).thenReturn(List.of(edition));
        when(predictionRepository.findByUserGoogleEmailAndLeagueIdIn(eq(EMAIL), anyCollection()))
                .thenReturn(List.of());
        when(leaderboardService.getLeaderboard(9L)).thenReturn(List.of());
        when(matchRepository.findUnfinishedStartingBetweenIn(anyCollection(), any(), any()))
                .thenReturn(List.of(thursday, monday, later));
        when(matchRepository.findByCompetitionIdIn(anyCollection())).thenReturn(List.of(thursday, monday, later));

        // El del lunes se cierra el jueves con su semana; la semana 11 aún no toca.
        assertThat(service.summaries(EMAIL).get(0).pendingPredictions()).isEqualTo(2);
    }

    @Test
    @DisplayName("La jornada en curso cuenta entera aunque se cierre dentro de más de una semana; la siguiente no")
    void countsTheWholeCurrentRoundBeyondAWeek() {
        League league = League.builder().id(11L).name("Copa").build();
        Competition competition = Competition.builder().id(15L).build();
        Edition edition = Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.MATCH_DAY).status("ACTIVE").build();
        Instant now = Instant.now();
        Match first = match(1L, now.plus(Duration.ofDays(12)), competition);
        first.setRound("Jornada 5");
        Match second = match(2L, now.plus(Duration.ofDays(16)), competition);
        second.setRound("Jornada 5");
        Match next = match(3L, now.plus(Duration.ofDays(20)), competition);
        next.setRound("Jornada 6");

        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(league));
        when(editionRepository.findByLeagueIdInAndStatus(List.of(11L), "ACTIVE")).thenReturn(List.of(edition));
        when(predictionRepository.findByUserGoogleEmailAndLeagueIdIn(eq(EMAIL), anyCollection()))
                .thenReturn(List.of());
        when(leaderboardService.getLeaderboard(11L)).thenReturn(List.of());
        when(matchRepository.findUnfinishedStartingBetweenIn(anyCollection(), any(), any()))
                .thenReturn(List.of(first, second, next));

        assertThat(service.summaries(EMAIL).get(0).pendingPredictions()).isEqualTo(2);
    }

    /** Una liga con la jornada 23 ya cerrada (un partido en juego) y la 24 y la 25 por jugar. */
    private List<Match> closedRound(PoolFormat format, List<Prediction> mine, ParticipantScoreDTO... ranking) {
        League league = League.builder().id(54L).name("Recién creada").build();
        Competition competition = Competition.builder().id(2L).build();
        Edition edition = Edition.builder().league(league).competition(competition)
                .poolFormat(format).status("ACTIVE").build();
        mine.forEach(prediction -> prediction.setEdition(edition));
        Instant now = Instant.now();
        Match live = match(1L, now.minus(Duration.ofHours(1)), competition);
        live.setRound("Jornada 23");
        live.setStatus(MatchStatusNormalized.LIVE);
        Match next = match(2L, now.plus(Duration.ofDays(9)), competition);
        next.setRound("Jornada 24");
        Match nextToo = match(3L, now.plus(Duration.ofDays(10)), competition);
        nextToo.setRound("Jornada 24");
        Match later = match(4L, now.plus(Duration.ofDays(16)), competition);
        later.setRound("Jornada 25");
        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(league));
        when(editionRepository.findByLeagueIdInAndStatus(List.of(54L), "ACTIVE")).thenReturn(List.of(edition));
        when(predictionRepository.findByUserGoogleEmailAndLeagueIdIn(eq(EMAIL), anyCollection())).thenReturn(mine);
        when(leaderboardService.getLeaderboard(54L)).thenReturn(List.of(ranking));
        when(matchRepository.findUnfinishedStartingBetweenIn(anyCollection(), any(), any()))
                .thenReturn(List.of(live, next, nextToo, later));
        return List.of(live, next, nextToo, later);
    }

    private LeagueSummaryDTO only() {
        return service.summaries(EMAIL).get(0);
    }

    @Test
    @DisplayName("Con la jornada en curso cerrada y sin nada predicho en ella, cuenta la siguiente abierta")
    void countsTheNextOpenRoundWhenTheCurrentOneWasMissed() {
        closedRound(PoolFormat.MATCH_DAY, List.of());

        assertThat(only().pendingPredictions()).isEqualTo(2);
        assertThat(only().completed()).isFalse();
    }

    @Test
    @DisplayName("Al predecir entera esa siguiente jornada, queda todo completado")
    void theNextRoundCanBeCompleted() {
        closedRound(PoolFormat.MATCH_DAY, List.of(Prediction.builder().id(21L).build()), row(21L, 0));
        when(matchPredictionRepository.findAnsweredPairs(anyCollection(), anyCollection()))
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, 2L}))
                .thenReturn(List.of(new Object[]{21L, 2L}, new Object[]{21L, 3L}));

        assertThat(only().pendingPredictions()).isEqualTo(1);
        LeagueSummaryDTO done = only();
        assertThat(done.pendingPredictions()).isZero();
        assertThat(done.completed()).isTrue();
    }

    @Test
    @DisplayName("Quien predijo algo en la jornada en curso no recibe avisos de la siguiente")
    void whoeverPredictedTheCurrentRoundKeepsItCompleted() {
        List<Match> calendar = closedRound(PoolFormat.MATCH_DAY, List.of(Prediction.builder().id(21L).build()),
                row(21L, 0));
        when(matchPredictionRepository.findAnsweredMatchesSince(anyCollection(), any()))
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, calendar.get(0)}));

        assertThat(only().pendingPredictions()).isZero();
        assertThat(only().completed()).isTrue();
    }

    @Test
    @DisplayName("Superviviente: falta un equipo, no un partido por cada uno, y con él elegido no falta nada")
    void survivorNeedsOneTeamPerRound() {
        List<Match> calendar = closedRound(PoolFormat.SURVIVOR, List.of(Prediction.builder().id(21L).build()),
                row(21L, 0));
        when(matchPredictionRepository.findAnsweredPairs(anyCollection(), anyCollection()))
                .thenReturn(List.of())
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, 3L}));

        assertThat(only().pendingPredictions()).isEqualTo(1);
        assertThat(only().completed()).isTrue();

        when(matchPredictionRepository.findAnsweredMatchesSince(anyCollection(), any()))
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, calendar.get(0)}));
        assertThat(only().pendingPredictions()).isZero();
    }

    @Test
    @DisplayName("Superviviente: al eliminado no le falta nada ni ha completado nada, aunque nunca eligiera")
    void theEliminatedSurvivorHasNothingPending() {
        closedRound(PoolFormat.SURVIVOR, List.of(),
                ParticipantScoreDTO.builder().userId(7L).total(0).eliminated(true).build());
        when(userAccountRepository.findByGoogleEmail(EMAIL)).thenReturn(java.util.Optional.of(
                app.porrapp.model.UserAccount.builder().id(7L).build()));

        assertThat(only().pendingPredictions()).isZero();
        assertThat(only().completed()).isFalse();
    }

    @Test
    @DisplayName("Dice cuándo se cierra lo primero que aún se puede predecir, con el margen de la liga")
    void saysWhenTheNextPickCloses() {
        List<Match> calendar = closedRound(PoolFormat.MATCH_DAY, List.of());
        assertThat(only().nextLockAt()).isEqualTo(calendar.get(1).getMatchDate());

        editionRepository.findByLeagueIdInAndStatus(List.of(54L), "ACTIVE").get(0).setLockOffsetMinutes(60);
        assertThat(only().nextLockAt()).isEqualTo(calendar.get(1).getMatchDate().minus(Duration.ofHours(1)));
    }

    @Test
    @DisplayName("Con la jornada en curso predicha y cerrada no dice ningún cierre")
    void saysNoClosingWhenNothingIsLeftToPick() {
        List<Match> calendar = closedRound(PoolFormat.MATCH_DAY, List.of(Prediction.builder().id(21L).build()),
                row(21L, 0));
        when(matchPredictionRepository.findAnsweredMatchesSince(anyCollection(), any()))
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, calendar.get(0)}));

        assertThat(only().nextLockAt()).isNull();
    }

    @Test
    @DisplayName("Superviviente: con su equipo sin jugar aún puede cambiarlo; con él jugando o eliminado, no hay cierre")
    void survivorClosingLastsWhileTheTeamCanChange() {
        List<Match> calendar = closedRound(PoolFormat.SURVIVOR, List.of(Prediction.builder().id(21L).build()),
                row(21L, 0));
        calendar.get(1).setRound("Jornada 23");
        when(matchPredictionRepository.findAnsweredPairs(anyCollection(), anyCollection()))
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, 2L}));
        when(matchPredictionRepository.findAnsweredMatchesSince(anyCollection(), any()))
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, calendar.get(1)}))
                .thenReturn(java.util.Collections.singletonList(new Object[]{21L, calendar.get(0)}));

        assertThat(only().nextLockAt()).isEqualTo(calendar.get(1).getMatchDate());
        assertThat(only().nextLockAt()).isNull();

        when(leaderboardService.getLeaderboard(54L)).thenReturn(List.of(
                ParticipantScoreDTO.builder().id(21L).total(0).eliminated(true).build()));
        assertThat(only().nextLockAt()).isNull();
    }

    @Test
    @DisplayName("Un adelantado de otra jornada que se juega con la actual cuenta, como en Inicio")
    void countsTheEarlyMatchPlayedWithTheCurrentRound() {
        List<Match> calendar = closedRound(PoolFormat.MATCH_DAY, List.of());
        calendar.get(1).setRound("Jornada 23");
        calendar.get(3).setRound("Jornada 30");
        calendar.get(3).setMatchDate(Instant.now().plus(Duration.ofDays(2)));

        // El de la 23 del día 9 y el de la 30 del día 2; el de la 24, no.
        assertThat(only().pendingPredictions()).isEqualTo(2);
    }

    @Test
    @DisplayName("Sin partidos en un mes, cuenta la primera jornada aunque esté más lejos")
    void countsTheFirstRoundEvenIfItIsMonthsAway() {
        League league = League.builder().id(60L).name("Verano").build();
        Competition competition = Competition.builder().id(2L).build();
        Edition edition = Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.MATCH_DAY).status("ACTIVE").build();
        Match first = match(1L, Instant.now().plus(Duration.ofDays(50)), competition);
        first.setRound("Jornada 1");
        Match second = match(2L, Instant.now().plus(Duration.ofDays(57)), competition);
        second.setRound("Jornada 2");
        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(league));
        when(editionRepository.findByLeagueIdInAndStatus(List.of(60L), "ACTIVE")).thenReturn(List.of(edition));
        when(predictionRepository.findByUserGoogleEmailAndLeagueIdIn(eq(EMAIL), anyCollection())).thenReturn(List.of());
        when(leaderboardService.getLeaderboard(60L)).thenReturn(List.of());
        when(matchRepository.findCompetitionIdsWithOpenMatches(anyCollection())).thenReturn(List.of(2L));
        when(matchRepository.findUnfinishedStartingBetweenIn(anyCollection(), any(), any()))
                .thenReturn(List.of()).thenReturn(List.of(first, second));

        assertThat(only().pendingPredictions()).isEqualTo(1);
    }

    @Test
    @DisplayName("Temporada completa: las zonas abiertas y sin acabar cuentan como una predicción pendiente")
    void unfinishedZonesCountAsPending() {
        League league = League.builder().id(10L).name("Temporada").build();
        Edition edition = Edition.builder().league(league).competition(Competition.builder().id(3L).build())
                .poolFormat(PoolFormat.SEASON).status("ACTIVE")
                .seasonPhases(java.util.EnumSet.of(app.porrapp.model.SeasonPhase.STANDINGS)).build();
        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(league));
        when(editionRepository.findByLeagueIdInAndStatus(anyList(), eq("ACTIVE"))).thenReturn(List.of(edition));
        when(predictionRepository.findByUserGoogleEmailAndLeagueIdIn(eq(EMAIL), anyCollection()))
                .thenReturn(List.of());
        when(leaderboardService.getLeaderboard(10L)).thenReturn(List.of());
        when(seasonStandingsService.incomplete(eq(edition), any(), any(Instant.class))).thenReturn(true, false);

        assertThat(service.summaries(EMAIL).get(0).pendingPredictions()).isEqualTo(1);
        assertThat(service.summaries(EMAIL).get(0).pendingPredictions()).isZero();

        Instant closes = Instant.now().plus(Duration.ofDays(3));
        when(seasonStandingsService.lockAt(edition)).thenReturn(closes);
        assertThat(service.summaries(EMAIL).get(0).nextLockAt()).isEqualTo(closes);
    }

    @Test
    @DisplayName("Sin predicción en una liga de cuadro no hay posición ni pendientes, y dice si ha terminado")
    void bracketLeagueWithoutPredictionHasNoRank() {
        League league = League.builder().id(8L).name("Cuadro").build();
        Edition edition = Edition.builder().league(league).competition(Competition.builder().id(4L).build())
                .poolFormat(PoolFormat.FULL_BRACKET).status("ACTIVE").build();

        when(leagueService.getUserLeagues(EMAIL)).thenReturn(List.of(league));
        when(editionRepository.findByLeagueIdInAndStatus(anyList(), eq("ACTIVE"))).thenReturn(List.of(edition));
        when(predictionRepository.findByUserGoogleEmailAndLeagueIdIn(eq(EMAIL), anyCollection()))
                .thenReturn(List.of());
        when(leaderboardService.getLeaderboard(8L)).thenReturn(List.of(row(30L, 10)));
        when(leagueClosure.isFinished(eq(edition), any(Instant.class), anySet())).thenReturn(true);

        assertThat(service.summaries(EMAIL)).containsExactly(new LeagueSummaryDTO(8L, null, null, 1, 0, true));
    }
}
