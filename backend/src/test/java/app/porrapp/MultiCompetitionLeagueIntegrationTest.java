package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchSelectionDTO;
import app.porrapp.dto.MatchSelectionRequest;
import app.porrapp.dto.MatchdayFixturePredictionDTO;
import app.porrapp.dto.MatchdayPointsDTO;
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
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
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
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import app.porrapp.util.AppTime;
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

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Ligas por jornadas que juntan partidos sueltos de varias competiciones oficiales, con Postgres real. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class MultiCompetitionLeagueIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueSetupService leagueSetupService;
    @Autowired private MatchSelectionService selectionService;
    @Autowired private MatchPredictionService matchPredictionService;
    @Autowired private LeaderboardService leaderboardService;
    @Autowired private MatchdayBreakdownService matchdayBreakdownService;
    @Autowired private ScoreInvalidationService scoreInvalidationService;
    @Autowired private CompetitionRepository competitions;
    @Autowired private TeamRepository teams;
    @Autowired private MatchRepository matches;
    @Autowired private EditionRepository editions;
    @Autowired private PredictionRepository predictions;
    @Autowired private MatchPredictionRepository matchPredictions;
    @Autowired private UserAccountRepository users;
    @Autowired private LeagueRepository leagues;
    @Autowired private app.porrapp.repository.LeaguePrizesRepository prizes;

    private Competition laliga;
    private Competition champions;
    private Competition premier;
    private Team madrid;
    private Team barcelona;
    private Team arsenal;
    private Team tottenham;
    private Team inter;
    /** Lunes de la semana que viene y de la siguiente (hora peninsular). */
    private LocalDate week1;
    private LocalDate week2;
    private Match clasico;
    private Match derby;
    private Match championsTuesday;
    private Match laligaNextWeek;
    private Match laligaOther;

    @BeforeEach
    void calendar() {
        String key = UUID.randomUUID().toString().substring(0, 8);
        laliga = competition("LaLiga " + key, "mc-esp." + key);
        champions = competition("Champions " + key, "mc-uefa." + key);
        premier = competition("Premier " + key, "mc-eng." + key);
        // Los equipos son los mismos en todas las competiciones (como los de ESPN).
        madrid = team("Real Madrid " + key);
        barcelona = team("Barcelona " + key);
        arsenal = team("Arsenal " + key);
        tottenham = team("Tottenham " + key);
        inter = team("Inter " + key);
        week1 = AppTime.day(Instant.now()).with(TemporalAdjusters.next(DayOfWeek.MONDAY));
        week2 = week1.plusWeeks(1);

        // Misma etiqueta «Jornada 12» en LaLiga y en la Premier, y «Jornada 4» en la Champions.
        championsTuesday = match(champions, inter, madrid, "Jornada 4", at(week1.plusDays(1), 21));
        clasico = match(laliga, madrid, barcelona, "Jornada 12", at(week1.plusDays(5), 21));
        derby = match(premier, arsenal, tottenham, "Jornada 12", at(week2.plusDays(6), 17));
        laligaNextWeek = match(laliga, barcelona, madrid, "Jornada 13", at(week2.plusDays(5), 18));
        laligaOther = match(laliga, barcelona, team("Getafe " + key), "Jornada 12", at(week1.plusDays(6), 14));
    }

    @Test
    @DisplayName("Con premios puestos no se pasa de jornadas a semanas ni al revés: cambiarían los pagos terminados")
    void prizesKeepTheKindOfRounds() {
        UserAccount admin = user();
        var one = pick(List.of(laliga), clasico, laligaNextWeek);
        var two = pick(List.of(laliga, champions), clasico, championsTuesday);
        League league = create(admin, one);
        prizes.save(new app.porrapp.model.LeaguePrizes(league.getId(), "{}", Instant.now()));

        assertThatThrownBy(() -> selectionService.update(league.getId(), admin.getGoogleEmail(), two))
                .isInstanceOf(BusinessException.class).hasMessageContaining("Los premios de la liga van por jornadas");
        assertThat(edition(league).isMultiCompetition()).isFalse();
        selectionService.update(league.getId(), admin.getGoogleEmail(), pick(List.of(laliga), clasico, laligaOther));

        prizes.deleteById(league.getId());
        selectionService.update(league.getId(), admin.getGoogleEmail(), two);
        assertThat(edition(league).isMultiCompetition()).isTrue();
        prizes.save(new app.porrapp.model.LeaguePrizes(league.getId(), "{}", Instant.now()));
        assertThatThrownBy(() -> selectionService.update(league.getId(), admin.getGoogleEmail(), one))
                .isInstanceOf(BusinessException.class).hasMessageContaining("Los premios de la liga van por semanas");
    }

    @Test
    @DisplayName("Con premios puestos no se añaden ni se quitan jornadas ya empezadas; las que faltan por jugar, sí")
    void prizesKeepTheStartedRounds() {
        UserAccount admin = user();
        Instant past = Instant.now().minus(java.time.Duration.ofDays(20));
        Match tenth = match(laliga, madrid, barcelona, "Jornada 10", past);
        Match ninth = match(laliga, barcelona, madrid, "Jornada 9", past.minus(java.time.Duration.ofDays(7)));
        League league = create(admin, pick(List.of(laliga), tenth, clasico));
        prizes.save(new app.porrapp.model.LeaguePrizes(league.getId(), "{}", Instant.now()));

        for (var request : List.of(pick(List.of(laliga), ninth, tenth, clasico), pick(List.of(laliga), clasico))) {
            assertThatThrownBy(() -> selectionService.update(league.getId(), admin.getGoogleEmail(), request))
                    .isInstanceOf(BusinessException.class).hasMessageContaining("jornadas ya empezadas");
        }
        selectionService.update(league.getId(), admin.getGoogleEmail(), pick(List.of(laliga), tenth, laligaNextWeek));

        prizes.deleteById(league.getId());
        selectionService.update(league.getId(), admin.getGoogleEmail(), pick(List.of(laliga), ninth, tenth, clasico));
    }

    @Test
    @DisplayName("Partidos sueltos de tres competiciones, agrupados por semana y no por la jornada de cada una")
    void looseMatchesGroupedByWeek() {
        UserAccount admin = user();
        League league = create(admin, pick(List.of(laliga, champions, premier), clasico, championsTuesday, derby));

        Edition edition = edition(league);
        assertThat(edition.isMultiCompetition()).isTrue();
        assertThat(edition.getCompetition().getId()).isEqualTo(laliga.getId());

        List<MatchdayFixturePredictionDTO> fixtures = fixtures(admin, league, null);
        assertThat(fixtures).extracting(MatchdayFixturePredictionDTO::getMatchId)
                .containsExactly(championsTuesday.getId(), clasico.getId(), derby.getId());
        assertThat(fixtures).extracting(MatchdayFixturePredictionDTO::getRound)
                .containsExactly("Semana " + week1, "Semana " + week1, "Semana " + week2);
        assertThat(fixtures).extracting(MatchdayFixturePredictionDTO::getCompetitionName)
                .containsExactly(champions.getName(), laliga.getName(), premier.getName());

        // La «Jornada 12» de LaLiga y la de la Premier no se juntan: cada una cae en su semana.
        assertThat(matchdayBreakdownService.getMatchdayBreakdown(league.getId())).extracting(MatchdayPointsDTO::getLabel)
                .containsExactly("Semana " + week1, "Semana " + week2);
        assertThat(fixtures(admin, league, "Semana " + week1)).extracting(MatchdayFixturePredictionDTO::getMatchId)
                .containsExactly(championsTuesday.getId(), clasico.getId());

        predict(admin, league, championsTuesday);
        predict(admin, league, derby);
        assertThatThrownBy(() -> predict(admin, league, laligaOther))
                .isInstanceOf(BusinessException.class).hasMessageContaining("no entra en esta liga");
        Competition copa = competition("Copa " + UUID.randomUUID(), "mc-copa." + UUID.randomUUID());
        Match copaMatch = match(copa, madrid, inter, "r16", at(week1.plusDays(2), 21));
        assertThatThrownBy(() -> predict(admin, league, copaMatch))
                .isInstanceOf(BusinessException.class).hasMessageContaining("no pertenece");

        // La sincronización frecuente y los avisos van por competición: cuentan la principal y las añadidas.
        assertThat(editions.findCompetitionIdsInUse())
                .contains(laliga.getId(), champions.getId(), premier.getId())
                .doesNotContain(copa.getId());
        assertThat(editions.findLeagueIdsUsingCompetitions(List.of(premier.getId()))).containsExactly(league.getId());
        assertThat(editions.findLeagueIdsUsingCompetitions(List.of(laliga.getId(), copa.getId())))
                .containsExactly(league.getId());
        assertThat(editions.findLeagueIdsUsingCompetitions(List.of(copa.getId()))).isEmpty();
    }

    @Test
    @DisplayName("Siguiendo a un equipo entran sus partidos de todas las competiciones de la liga")
    void followedTeamAcrossCompetitions() {
        UserAccount admin = user();
        League league = create(admin, new MatchSelectionRequest(MatchSelectionMode.CUSTOM, List.of(madrid.getId()),
                null, null, List.of(laliga.getId(), champions.getId())));

        assertThat(fixtures(admin, league, null)).extracting(MatchdayFixturePredictionDTO::getMatchId)
                .containsExactly(championsTuesday.getId(), clasico.getId(), laligaNextWeek.getId());
    }

    @Test
    @DisplayName("Con cierre por jornada, la semana se cierra con su primer partido, sea de la competición que sea")
    void perRoundLockClosesTheWholeWeek() {
        UserAccount admin = user();
        League league = create(admin, pick(List.of(laliga, champions), clasico, championsTuesday, laligaNextWeek));
        Edition edition = edition(league);
        edition.setLockMode(PredictionLockMode.PER_ROUND);
        edition.setLockOffsetMinutes(0);
        editions.save(edition);

        List<MatchdayFixturePredictionDTO> fixtures = fixtures(admin, league, null);
        assertThat(lockAt(fixtures, clasico)).isEqualTo(championsTuesday.getMatchDate());
        assertThat(lockAt(fixtures, laligaNextWeek)).isEqualTo(laligaNextWeek.getMatchDate());
    }

    @Test
    @DisplayName("En la administración se añaden competiciones; quitar una borra solo predicciones abiertas")
    void adminAddsAndRemovesCompetitions() {
        UserAccount admin = user();
        League league = create(admin, new MatchSelectionRequest(MatchSelectionMode.CUSTOM, null,
                List.of(clasico.getId()), null));
        assertThat(edition(league).isMultiCompetition()).isFalse();

        MatchSelectionDTO added = selectionService.update(league.getId(), admin.getGoogleEmail(),
                pick(List.of(laliga, premier), clasico, derby));
        assertThat(added.competitionIds()).containsExactly(laliga.getId(), premier.getId());
        assertThat(added.competitions()).extracting(MatchSelectionDTO.CompetitionItem::name)
                .containsExactly(laliga.getName(), premier.getName());
        assertThat(added.matches()).filteredOn(MatchSelectionDTO.Item::selected)
                .extracting(MatchSelectionDTO.Item::round)
                .containsExactly("Semana " + week1, "Semana " + week2);
        assertThat(edition(league).isMultiCompetition()).isTrue();

        predict(admin, league, derby);
        MatchSelectionDTO view = selectionService.view(league.getId(), admin.getGoogleEmail());
        assertThat(view.competitions()).noneMatch(MatchSelectionDTO.CompetitionItem::locked);

        // Sin la Premier vuelve a ser de una competición: el derbi, aún abierto, sale con su predicción.
        MatchSelectionDTO removed = selectionService.update(league.getId(), admin.getGoogleEmail(),
                new MatchSelectionRequest(MatchSelectionMode.CUSTOM, null, List.of(clasico.getId()), null,
                        List.of(laliga.getId())));
        assertThat(removed.removedPredictions()).isEqualTo(1);
        assertThat(removed.competitionIds()).containsExactly(laliga.getId());
        assertThat(edition(league).isMultiCompetition()).isFalse();
        assertThat(fixtures(admin, league, null)).extracting(MatchdayFixturePredictionDTO::getRound)
                .containsExactly("Jornada 12");
    }

    @Test
    @DisplayName("Una competición con partidos cerrados y con predicciones no se puede quitar")
    void competitionWithClosedPredictionsStays() {
        Match played = match(premier, tottenham, arsenal, "Jornada 10", Instant.now().minus(2, ChronoUnit.DAYS));
        played.setFinished(true);
        played.setHomeScore(2);
        played.setAwayScore(0);
        played.setStatus(MatchStatusNormalized.FINISHED);
        matches.save(played);
        UserAccount admin = user();
        League league = create(admin, pick(List.of(laliga, premier), clasico, played));
        Prediction prediction = predictions.save(Prediction.builder().user(admin).edition(edition(league))
                .name("Ana").createdAt(Instant.now()).build());
        matchPredictions.save(MatchPrediction.builder().prediction(prediction).match(played)
                .homeScore(2).awayScore(0).predictionSign("1").pointsAwarded(3).build());

        MatchSelectionDTO view = selectionService.view(league.getId(), admin.getGoogleEmail());
        assertThat(view.competitions()).filteredOn(item -> item.id().equals(premier.getId()))
                .singleElement().satisfies(item -> assertThat(item.locked()).isTrue());

        assertThatThrownBy(() -> selectionService.update(league.getId(), admin.getGoogleEmail(),
                new MatchSelectionRequest(MatchSelectionMode.CUSTOM, null, List.of(clasico.getId()), null,
                        List.of(laliga.getId()))))
                .isInstanceOf(BusinessException.class).hasMessageContaining("No puedes quitar " + premier.getName());
        assertThat(matchPredictions.findByPredictionId(prediction.getId())).hasSize(1);

        // Recalcular la competición también marca las porras de las ligas que la juntan con otras.
        assertThat(leaderboardService.getLeaderboard(league.getId()).get(0).getTotal()).isEqualTo(3);
        assertThat(scoreInvalidationService.invalidateCompetition(premier.getId())).isEqualTo(1);
    }

    @Test
    @DisplayName("Varias competiciones solo con partidos elegidos, oficiales y del mismo deporte")
    void validatesCompetitions() {
        UserAccount admin = user();
        League league = create(admin, null);
        String email = admin.getGoogleEmail();

        assertThatThrownBy(() -> selectionService.update(league.getId(), email, new MatchSelectionRequest(
                MatchSelectionMode.ALL, null, null, null, List.of(laliga.getId(), premier.getId()))))
                .isInstanceOf(BusinessException.class).hasMessageContaining("elige los equipos o los partidos");

        Competition lol = competition("Worlds " + UUID.randomUUID(), "lol.mc-" + UUID.randomUUID());
        assertThatThrownBy(() -> selectionService.update(league.getId(), email, new MatchSelectionRequest(
                MatchSelectionMode.CUSTOM, null, List.of(clasico.getId()), null, List.of(laliga.getId(), lol.getId()))))
                .isInstanceOf(BusinessException.class).hasMessageContaining("mismo deporte");

        assertThatThrownBy(() -> selectionService.update(league.getId(), email, new MatchSelectionRequest(
                MatchSelectionMode.CUSTOM, null, List.of(laligaNextWeek.getId(), derby.getId()), null,
                List.of(laliga.getId()))))
                .isInstanceOf(BusinessException.class).hasMessageContaining("partido");

        assertThat(edition(league).getMatchSelection()).isEqualTo(MatchSelectionMode.ALL);
        assertThat(edition(league).isMultiCompetition()).isFalse();
    }

    @Test
    @DisplayName("Crear la liga con todos los partidos de varias competiciones se rechaza y no crea nada")
    void createRejectsAllMatchesFromSeveralCompetitions() {
        UserAccount admin = user();
        long before = leagues.count();

        assertThatThrownBy(() -> create(admin, new MatchSelectionRequest(MatchSelectionMode.ALL, null, null, null,
                List.of(laliga.getId(), premier.getId()))))
                .isInstanceOf(BusinessException.class).hasMessageContaining("elige los equipos o los partidos");
        assertThat(leagues.count()).isEqualTo(before);

        // Con solo la suya, «todos los partidos» es lo de siempre.
        League league = create(admin, new MatchSelectionRequest(MatchSelectionMode.ALL, null, null, null,
                List.of(laliga.getId())));
        assertThat(edition(league).isMultiCompetition()).isFalse();
        assertThat(edition(league).getMatchSelection()).isEqualTo(MatchSelectionMode.ALL);
    }

    @Test
    @DisplayName("El calendario para crear la liga junta las competiciones elegidas por semanas")
    void wizardCalendar() {
        MatchSelectionDTO calendar = selectionService.competitionCalendar(List.of(laliga.getId(), champions.getId()),
                app.porrapp.util.AppTime.ZONE);

        assertThat(calendar.competitionIds()).containsExactly(laliga.getId(), champions.getId());
        assertThat(calendar.matches()).extracting(MatchSelectionDTO.Item::id)
                .containsExactly(championsTuesday.getId(), clasico.getId(), laligaOther.getId(), laligaNextWeek.getId());
        assertThat(calendar.matches()).extracting(MatchSelectionDTO.Item::round)
                .containsExactly("Semana " + week1, "Semana " + week1, "Semana " + week1, "Semana " + week2);
        assertThat(calendar.matches()).extracting(MatchSelectionDTO.Item::competitionId)
                .containsExactly(champions.getId(), laliga.getId(), laliga.getId(), laliga.getId());
    }

    private static MatchSelectionRequest pick(List<Competition> competitions, Match... picked) {
        return new MatchSelectionRequest(MatchSelectionMode.CUSTOM, null,
                java.util.Arrays.stream(picked).map(Match::getId).toList(), null,
                competitions.stream().map(Competition::getId).toList());
    }

    private League create(UserAccount admin, MatchSelectionRequest selection) {
        return leagueSetupService.create(new NewLeague("Peña", admin.getGoogleEmail(), laliga.getId(),
                PoolFormat.MATCH_DAY, false, null, null),
                new LeagueSetup(null, null, null, null, null, null, selection));
    }

    private Edition edition(League league) {
        return editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow();
    }

    private List<MatchdayFixturePredictionDTO> fixtures(UserAccount user, League league, String round) {
        return matchPredictionService.getMatchdayFixtures(user.getGoogleEmail(), league.getId(), round);
    }

    private static Instant lockAt(List<MatchdayFixturePredictionDTO> fixtures, Match match) {
        return fixtures.stream().filter(fixture -> fixture.getMatchId().equals(match.getId()))
                .findFirst().orElseThrow().getLockAt();
    }

    private void predict(UserAccount user, League league, Match match) {
        MatchPredictionItemDTO item = new MatchPredictionItemDTO();
        item.setMatchId(match.getId());
        item.setHomeScore(2);
        item.setAwayScore(1);
        matchPredictionService.saveMatchdayPredictions(user.getGoogleEmail(), league.getId(), List.of(item));
    }

    private static Instant at(LocalDate day, int hour) {
        return AppTime.fromLocal(day.atTime(LocalTime.of(hour, 0)));
    }

    private Competition competition(String name, String externalId) {
        return competitions.save(Competition.builder().name(name).externalId(externalId).build());
    }

    private Team team(String name) {
        return teams.save(Team.builder().name(name).build());
    }

    private Match match(Competition competition, Team home, Team away, String round, Instant date) {
        return matches.save(Match.builder().competition(competition).homeTeam(home).awayTeam(away).round(round)
                .matchDate(date).finished(false).status(MatchStatusNormalized.SCHEDULED)
                .externalId("mc-" + UUID.randomUUID()).build());
    }

    private UserAccount user() {
        String email = "mc-" + UUID.randomUUID() + "@test.invalid";
        return users.save(UserAccount.builder().googleEmail(email).googleName("Ana").participantName("Ana").build());
    }
}
