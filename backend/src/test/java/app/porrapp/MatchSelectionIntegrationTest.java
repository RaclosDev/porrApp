package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchSelectionDTO;
import app.porrapp.dto.MatchSelectionRequest;
import app.porrapp.dto.MatchdayFixturePredictionDTO;
import app.porrapp.dto.MatchdayPointsDTO;
import app.porrapp.dto.PredictionCopyTargetDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchSelectionMode;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.LeagueSetup;
import app.porrapp.service.league.LeagueSetupService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.MatchdayBreakdownService;
import app.porrapp.service.prediction.MatchPredictionService;
import app.porrapp.service.prediction.MatchSelectionService;
import app.porrapp.service.prediction.PredictionCopyService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Ligas que eligen sus partidos, con Postgres real. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class MatchSelectionIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueSetupService leagueSetupService;
    @Autowired private MatchSelectionService selectionService;
    @Autowired private MatchPredictionService matchPredictionService;
    @Autowired private PredictionCopyService copyService;
    @Autowired private app.porrapp.service.league.LeagueScoringService scoringService;
    @Autowired private LeaderboardService leaderboardService;
    @Autowired private MatchdayBreakdownService matchdayBreakdownService;
    @Autowired private CompetitionRepository competitions;
    @Autowired private TeamRepository teams;
    @Autowired private MatchRepository matches;
    @Autowired private EditionRepository editions;
    @Autowired private PredictionRepository predictions;
    @Autowired private MatchPredictionRepository matchPredictions;
    @Autowired private UserAccountRepository users;
    @Autowired private app.porrapp.repository.LeagueRepository leagues;

    private final Instant now = Instant.now();
    private Competition competition;
    private Team madrid;
    private Team betis;
    private Team celta;
    private Team getafe;
    private Match playedMadridBetis;
    private Match celtaGetafe;
    private Match madridCelta;
    private Match betisGetafe;

    @BeforeEach
    void calendar() {
        String key = UUID.randomUUID().toString().substring(0, 8);
        competition = competitions.save(Competition.builder().name("Liga " + key).externalId("sel." + key).build());
        madrid = team("Madrid " + key);
        betis = team("Betis " + key);
        celta = team("Celta " + key);
        getafe = team("Getafe " + key);
        playedMadridBetis = match(madrid, betis, "Jornada 1", now.minus(3, ChronoUnit.DAYS), true);
        celtaGetafe = match(celta, getafe, "Jornada 2", now.plus(2, ChronoUnit.DAYS), false);
        madridCelta = match(madrid, celta, "Jornada 2", now.plus(3, ChronoUnit.DAYS), false);
        betisGetafe = match(betis, getafe, "Jornada 3", now.plus(9, ChronoUnit.DAYS), false);
    }

    @Test
    @DisplayName("Una liga de un equipo ve solo sus partidos, también los que lleguen después")
    void followedTeamLeague() {
        UserAccount admin = user();
        League league = create(admin, new MatchSelectionRequest(MatchSelectionMode.CUSTOM, List.of(madrid.getId()),
                null, null));

        assertThat(fixtureIds(admin, league)).containsExactly(playedMadridBetis.getId(), madridCelta.getId());
        assertThat(matchdayBreakdownService.getMatchdayBreakdown(league.getId())).extracting(MatchdayPointsDTO::getLabel)
                .containsExactly("Jornada 1", "Jornada 2");

        // ESPN carga más tarde otro partido del equipo: entra solo.
        Match later = match(getafe, madrid, "Jornada 4", now.plus(16, ChronoUnit.DAYS), false);
        assertThat(fixtureIds(admin, league)).contains(later.getId()).doesNotContain(betisGetafe.getId());

        assertThatThrownBy(() -> predict(admin, league, celtaGetafe))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("no entra en esta liga");
    }

    @Test
    @DisplayName("La portada pide solo la jornada en curso de la liga, que no siempre es la de la competición")
    void currentRoundOfTheLeague() {
        UserAccount admin = user();
        League everything = create(admin, null);
        League getafeOnly = create(admin, new MatchSelectionRequest(MatchSelectionMode.CUSTOM, List.of(getafe.getId()),
                null, null));
        League played = create(admin, new MatchSelectionRequest(MatchSelectionMode.CUSTOM, null,
                List.of(playedMadridBetis.getId()), null));

        assertThat(currentRoundIds(admin, everything)).containsExactly(celtaGetafe.getId(), madridCelta.getId());
        assertThat(currentRoundIds(admin, getafeOnly)).containsExactly(celtaGetafe.getId());
        // Con todo jugado, la última jornada.
        assertThat(currentRoundIds(admin, played)).containsExactly(playedMadridBetis.getId());
    }

    @Test
    @DisplayName("Partidos elegidos a mano, y vuelta a todos")
    void handPickedMatches() {
        UserAccount admin = user();
        League league = create(admin, new MatchSelectionRequest(MatchSelectionMode.CUSTOM, null,
                List.of(celtaGetafe.getId(), betisGetafe.getId()), null));

        assertThat(fixtureIds(admin, league)).containsExactly(celtaGetafe.getId(), betisGetafe.getId());

        MatchSelectionDTO all = selectionService.update(league.getId(), admin.getGoogleEmail(),
                new MatchSelectionRequest(MatchSelectionMode.ALL, null, null, null));
        assertThat(all.mode()).isEqualTo("ALL");
        assertThat(all.matches()).allMatch(MatchSelectionDTO.Item::selected);
        assertThat(fixtureIds(admin, league)).hasSize(4);
    }

    @Test
    @DisplayName("Quitar un partido abierto borra sus predicciones; uno cerrado con predicciones se queda")
    void removingMatchesKeepsTheStandings() {
        UserAccount admin = user();
        League league = create(admin, null);
        predict(admin, league, madridCelta);
        // Una predicción ya puntuada de un partido terminado.
        Prediction prediction = predictions.findByUserGoogleEmailAndEditionLeagueId(admin.getGoogleEmail(),
                league.getId()).orElseThrow();
        matchPredictions.save(MatchPrediction.builder().prediction(prediction).match(playedMadridBetis)
                .homeScore(1).awayScore(0).predictionSign("1").pointsAwarded(3).build());
        int pointsBefore = leaderboardService.getLeaderboard(league.getId()).get(0).getTotal();
        assertThat(pointsBefore).isEqualTo(3);

        MatchSelectionDTO result = selectionService.update(league.getId(), admin.getGoogleEmail(),
                new MatchSelectionRequest(MatchSelectionMode.CUSTOM, null, List.of(betisGetafe.getId()), null));

        assertThat(result.keptMatches()).isEqualTo(1);
        assertThat(result.removedPredictions()).isEqualTo(1);
        assertThat(result.includedMatchIds()).containsExactlyInAnyOrder(betisGetafe.getId(), playedMadridBetis.getId());
        assertThat(result.matches()).filteredOn(item -> item.id().equals(playedMadridBetis.getId()))
                .singleElement().satisfies(item -> assertThat(item.locked()).isTrue());
        assertThat(matchPredictions.findByPredictionId(prediction.getId())).extracting(mp -> mp.getMatch().getId())
                .containsExactly(playedMadridBetis.getId());
        assertThat(leaderboardService.getLeaderboard(league.getId()).get(0).getTotal()).isEqualTo(pointsBefore);
    }

    @Test
    @DisplayName("Solo el administrador de una liga por jornadas oficial elige partidos")
    void onlyAdminsOfOfficialMatchdayLeagues() {
        UserAccount admin = user();
        League league = create(admin, null);
        UserAccount other = user();
        MatchSelectionRequest request = new MatchSelectionRequest(MatchSelectionMode.CUSTOM, List.of(madrid.getId()),
                null, null);

        assertThatThrownBy(() -> selectionService.update(league.getId(), other.getGoogleEmail(), request))
                .isInstanceOf(BusinessException.class).hasMessageContaining("administrador");

        League survivor = leagueSetupService.create(new NewLeague("Superviviente", admin.getGoogleEmail(),
                competition.getId(), PoolFormat.SURVIVOR, false, null, null), LeagueSetup.NONE);
        assertThatThrownBy(() -> selectionService.update(survivor.getId(), admin.getGoogleEmail(), request))
                .isInstanceOf(BusinessException.class).hasMessageContaining("jornadas");

        Team stranger = teams.save(Team.builder().name("Otro " + UUID.randomUUID()).build());
        assertThatThrownBy(() -> selectionService.update(league.getId(), admin.getGoogleEmail(),
                new MatchSelectionRequest(MatchSelectionMode.CUSTOM, List.of(stranger.getId()), null, null)))
                .isInstanceOf(BusinessException.class).hasMessageContaining("equipo");
        Edition edition = editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow();
        assertThat(edition.getMatchSelection()).isEqualTo(MatchSelectionMode.ALL);
    }

    @Test
    @DisplayName("Con cierre por jornada, la jornada es la de la liga y quitar partidos no reabre ninguno predicho")
    void perRoundLockFollowsTheLeagueWithoutReopening() {
        // Jornada 5: uno ya empezado y otro mañana, cerrado porque la jornada empezó.
        Match started = match(celta, betis, "Jornada 5", now.minus(1, ChronoUnit.HOURS), false);
        Match tomorrow = match(madrid, getafe, "Jornada 5", now.plus(1, ChronoUnit.DAYS), false);
        UserAccount admin = user();

        // Liga nueva del Madrid: la jornada 5 empieza mañana con su partido.
        League club = create(admin, new MatchSelectionRequest(MatchSelectionMode.CUSTOM, List.of(madrid.getId()),
                null, null));
        perRound(club);
        predict(admin, club, tomorrow);

        // Liga de todos: el partido de mañana ya está cerrado y alguien lo predijo antes.
        League all = create(admin, null);
        perRound(all);
        Prediction prediction = predictions.save(Prediction.builder().user(admin)
                .edition(editions.findByLeagueIdAndStatus(all.getId(), "ACTIVE").orElseThrow())
                .name("Ana").createdAt(now).build());
        matchPredictions.save(MatchPrediction.builder().prediction(prediction).match(tomorrow)
                .homeScore(1).awayScore(1).predictionSign("X").build());

        MatchSelectionDTO result = selectionService.update(all.getId(), admin.getGoogleEmail(),
                new MatchSelectionRequest(MatchSelectionMode.CUSTOM, List.of(madrid.getId()), null, null));

        // Quitar el ya empezado reabriría el de mañana: se queda.
        assertThat(result.keptMatches()).isEqualTo(1);
        assertThat(result.matches()).filteredOn(MatchSelectionDTO.Item::selected).extracting(MatchSelectionDTO.Item::id)
                .contains(started.getId(), tomorrow.getId());
        assertThat(matchPredictions.findByPredictionId(prediction.getId())).hasSize(1);
    }

    @Test
    @DisplayName("Copiar a otra liga rellena solo lo que falta: ni pisa, ni entra en lo que esa liga no juega")
    void copyFillsOnlyTheGaps() {
        UserAccount admin = user();
        String email = admin.getGoogleEmail();
        League from = create(admin, null);
        League to = create(admin, null);
        League onlyCelta = create(admin, new MatchSelectionRequest(MatchSelectionMode.CUSTOM, null,
                List.of(madridCelta.getId()), null));
        League survivor = leagueSetupService.create(new NewLeague("Superviviente", email, competition.getId(),
                PoolFormat.SURVIVOR, false, null, null), new LeagueSetup(null, null, null, null, null, null, null));
        assertThat(copyService.targets(email, from.getId(), "Jornada 2")).isEmpty();
        predict(admin, from, celtaGetafe);
        predict(admin, from, madridCelta);
        predict(admin, from, betisGetafe);
        // En la de destino ya hay una predicción, distinta: se queda como está.
        matchPredictionService.saveMatchdayPredictions(email, to.getId(), List.of(MatchPredictionItemDTO.builder()
                .matchId(madridCelta.getId()).homeScore(0).awayScore(3).build()));

        assertThat(copyService.targets(email, from.getId(), "Jornada 2"))
                .extracting(PredictionCopyTargetDTO::leagueId, PredictionCopyTargetDTO::count)
                .containsExactlyInAnyOrder(org.assertj.core.groups.Tuple.tuple(to.getId(), 1),
                        org.assertj.core.groups.Tuple.tuple(onlyCelta.getId(), 1));
        assertThat(copyService.copy(email, from.getId(), to.getId(), "Jornada 2")).isEqualTo(1);
        assertThat(copyService.copy(email, from.getId(), onlyCelta.getId(), "Jornada 2")).isEqualTo(1);

        assertThat(scores(admin, to)).containsExactlyInAnyOrder(celtaGetafe.getId() + " 2-1",
                madridCelta.getId() + " 0-3");
        assertThat(scores(admin, onlyCelta)).containsExactly(madridCelta.getId() + " 2-1");
        // Ya no queda nada que copiar, y repetirlo no hace nada.
        assertThat(copyService.targets(email, from.getId(), "Jornada 2")).isEmpty();
        assertThat(copyService.copy(email, from.getId(), to.getId(), "Jornada 2")).isZero();
        // En superviviente cada elección gasta un equipo: ni de ida ni de vuelta.
        assertThatThrownBy(() -> copyService.copy(email, from.getId(), survivor.getId(), "Jornada 2"))
                .isInstanceOf(BusinessException.class);
        assertThat(copyService.targets(email, survivor.getId(), "Jornada 2")).isEmpty();
    }

    @Test
    @DisplayName("Un marcador se copia como signo donde solo se predice el signo, y un signo se copia sin inventar marcador")
    void copyRespectsWhatEachLeagueAsks() {
        UserAccount admin = user();
        String email = admin.getGoogleEmail();
        League withScore = create(admin, null);
        League onlySign = create(admin, null);
        scoringService.updateScoring(onlySign.getId(),
                app.porrapp.scoring.ScoringRuleSet.builder().scorePrediction(0).build(), email);
        predict(admin, withScore, celtaGetafe);
        matchPredictionService.saveMatchdayPredictions(email, onlySign.getId(), List.of(
                MatchPredictionItemDTO.builder().matchId(madridCelta.getId()).sign("X").build()));

        assertThat(copyService.targets(email, onlySign.getId(), "Jornada 2")).singleElement()
                .satisfies(target -> assertThat(target.count()).isEqualTo(1));
        assertThat(copyService.copy(email, onlySign.getId(), withScore.getId(), "Jornada 2")).isEqualTo(1);
        assertThat(copyService.copy(email, withScore.getId(), onlySign.getId(), "Jornada 2")).isEqualTo(1);

        assertThat(scores(admin, onlySign)).containsExactlyInAnyOrder(madridCelta.getId() + " X",
                celtaGetafe.getId() + " 1");
        assertThat(scores(admin, withScore)).containsExactlyInAnyOrder(madridCelta.getId() + " X",
                celtaGetafe.getId() + " 2-1");
    }

    @Test
    @DisplayName("Solo se copia entre ligas propias, aunque la otra sea pública, y nunca un partido cerrado")
    void copyNeedsMembershipAndOpenMatches() {
        UserAccount admin = user();
        UserAccount other = user();
        League mine = create(admin, null);
        League foreign = create(other, null);
        predict(admin, mine, celtaGetafe);
        foreign.setPublicLeague(true);
        leagues.save(foreign);

        String email = admin.getGoogleEmail();
        assertThat(copyService.targets(email, mine.getId(), "Jornada 2")).isEmpty();
        assertThatThrownBy(() -> copyService.copy(email, mine.getId(), foreign.getId(), "Jornada 2"))
                .isInstanceOf(BusinessException.class).hasMessageContaining("No perteneces");
        assertThatThrownBy(() -> copyService.copy(email, foreign.getId(), mine.getId(), "Jornada 2"))
                .isInstanceOf(BusinessException.class).hasMessageContaining("No perteneces");
        assertThatThrownBy(() -> copyService.targets(email, foreign.getId(), "Jornada 2"))
                .isInstanceOf(BusinessException.class).hasMessageContaining("No perteneces");

        League second = create(admin, null);
        celtaGetafe.setMatchDate(now.minus(1, ChronoUnit.HOURS));
        matches.save(celtaGetafe);
        assertThat(copyService.targets(email, mine.getId(), "Jornada 2")).isEmpty();
        assertThat(copyService.copy(email, mine.getId(), second.getId(), "Jornada 2")).isZero();
    }

    /** Lo guardado del usuario en la liga: «partido marcador» o, sin marcador, «partido signo». */
    private List<String> scores(UserAccount user, League league) {
        return matchPredictionService.getMatchdayFixtures(user.getGoogleEmail(), league.getId(), null).stream()
                .filter(fixture -> fixture.getPredSign() != null)
                .map(fixture -> fixture.getMatchId() + " " + (fixture.getPredHomeScore() == null ? fixture.getPredSign()
                        : fixture.getPredHomeScore() + "-" + fixture.getPredAwayScore())).toList();
    }

    private void perRound(League league) {
        Edition edition = editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow();
        edition.setLockMode(app.porrapp.model.PredictionLockMode.PER_ROUND);
        editions.save(edition);
    }

    private League create(UserAccount admin, MatchSelectionRequest selection) {
        return leagueSetupService.create(new NewLeague("Peña", admin.getGoogleEmail(), competition.getId(),
                PoolFormat.MATCH_DAY, false, null, null),
                new LeagueSetup(null, null, null, null, null, null, selection));
    }

    private List<Long> currentRoundIds(UserAccount user, League league) {
        return matchPredictionService.getMatchdayFixtures(user.getGoogleEmail(), league.getId(),
                MatchPredictionService.CURRENT_ROUND).stream().map(MatchdayFixturePredictionDTO::getMatchId).toList();
    }

    private List<Long> fixtureIds(UserAccount user, League league) {
        return matchPredictionService.getMatchdayFixtures(user.getGoogleEmail(), league.getId(), null).stream()
                .map(MatchdayFixturePredictionDTO::getMatchId).toList();
    }

    private void predict(UserAccount user, League league, Match match) {
        MatchPredictionItemDTO item = new MatchPredictionItemDTO();
        item.setMatchId(match.getId());
        item.setHomeScore(2);
        item.setAwayScore(1);
        matchPredictionService.saveMatchdayPredictions(user.getGoogleEmail(), league.getId(), List.of(item));
    }

    private Team team(String name) {
        return teams.save(Team.builder().name(name).competition(competition).build());
    }

    private Match match(Team home, Team away, String round, Instant date, boolean finished) {
        return matches.save(Match.builder().competition(competition).homeTeam(home).awayTeam(away).round(round)
                .matchDate(date).finished(finished).homeScore(finished ? 1 : null).awayScore(finished ? 0 : null)
                .status(finished ? MatchStatusNormalized.FINISHED : MatchStatusNormalized.SCHEDULED)
                .externalId("sel-" + UUID.randomUUID()).build());
    }

    private UserAccount user() {
        String email = "sel-" + UUID.randomUUID() + "@test.invalid";
        return users.save(UserAccount.builder().googleEmail(email).googleName("Ana").participantName("Ana").build());
    }
}
