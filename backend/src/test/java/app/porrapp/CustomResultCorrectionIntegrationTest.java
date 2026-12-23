package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.CustomMatchRequest;
import app.porrapp.dto.CustomResultRequest;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchResponseDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.league.NewLeague;
import app.porrapp.service.prediction.CustomBracketScoringService;
import app.porrapp.service.prediction.CustomCompetitionService;
import app.porrapp.service.prediction.MatchPredictionService;
import app.porrapp.service.prediction.PredictionService;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Corregir y quitar resultados de una competición propia sin dejar el cuadro ni los puntos a medias. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class CustomResultCorrectionIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeagueService leagueService;
    @Autowired private LeagueMembershipService membershipService;
    @Autowired private CustomCompetitionService custom;
    @Autowired private CustomBracketScoringService scoring;
    @Autowired private MatchPredictionService matchPredictionService;
    @Autowired private PredictionService predictionService;
    @Autowired private MatchRepository matches;
    @Autowired private PredictionRepository predictions;
    @Autowired private MatchPredictionRepository matchPredictions;
    @Autowired private UserAccountRepository users;
    @Autowired private PlatformTransactionManager transactions;

    private UserAccount admin;
    private UserAccount member;
    private League league;
    private Long uno;
    private Long dos;
    private Long tres;
    private Long cuatro;

    @BeforeEach
    void people() {
        admin = user();
        member = user();
    }

    @Test
    @DisplayName("Al corregir una semifinal, el nuevo ganador ocupa el sitio del eliminado en la final")
    void correctingAResultMovesTheNewWinnerToTheNextRound() {
        List<Long> semis = bracketLeague();
        predictBracket(member, "Dos", "Tres", "Dos");
        result(semis.get(0), 1, 0, null);
        result(semis.get(1), 1, 0, null);
        Long finalId = match(uno, tres, "bracket-2");

        // Mismo ganador con otro marcador: la final no cambia.
        result(semis.get(0), 3, 0, null);
        assertThat(teamsOf(finalId)).containsExactly("Uno", "Tres");
        // Empate con otro ganador en el desempate.
        result(semis.get(0), 1, 1, dos);

        assertThat(teamsOf(finalId)).containsExactly("Dos", "Tres");
        int before = points(member);
        result(finalId, 2, 0, null);
        assertThat(points(member)).isGreaterThan(before);

        assertThatThrownBy(() -> result(semis.get(0), 1, 0, null))
                .isInstanceOf(BusinessException.class).hasMessage("Quita antes el resultado de Dos – Tres");
        assertThat(teamsOf(finalId)).containsExactly("Dos", "Tres");
        // Sin cambiar de ganador sí se puede.
        result(semis.get(0), 0, 4, null);

        clear(finalId);
        assertThat(points(member)).isEqualTo(before);
        result(semis.get(0), 1, 0, null);
        assertThat(teamsOf(finalId)).containsExactly("Uno", "Tres");
    }

    @Test
    @DisplayName("El eliminado también sale de la ronda a la que pasó con un descanso")
    void theChangeGoesThroughByes() {
        league(PoolFormat.KNOCKOUTS_ONLY);
        Long cinco = team("Cinco");
        match(uno, dos, "bracket-1");
        match(tres, cuatro, "bracket-1");
        Long third = match(cinco, team("Seis"), "bracket-1");
        result(third, 1, 0, null);
        Long bye = match(cinco, null, "bracket-2");
        Long last = match(cinco, tres, "bracket-3");

        result(third, 0, 1, null);

        assertThat(matches.findById(bye).orElseThrow().getHomeTeam().getId())
                .isEqualTo(matches.findById(last).orElseThrow().getHomeTeam().getId()).isNotEqualTo(cinco);
    }

    @Test
    @DisplayName("Quitar un resultado lo deja sin jugar y sin puntos, salvo con la ronda siguiente jugada")
    void clearingAResult() {
        List<Long> semis = bracketLeague();
        predictBracket(member, "Uno", "Tres", "Uno");
        result(semis.get(0), 1, 0, null);
        assertThat(points(member)).isPositive();

        MatchResponseDTO cleared = clear(semis.get(0));
        assertThat(cleared.finished()).isFalse();
        assertThat(cleared.homeScore()).isNull();
        assertThat(cleared.winner()).isNull();
        assertThat(matches.findById(semis.get(0)).orElseThrow().getStatus()).isEqualTo(MatchStatusNormalized.SCHEDULED);
        assertThat(points(member)).isZero();
        // Repetirlo no hace nada.
        clear(semis.get(0));

        result(semis.get(0), 1, 0, null);
        result(semis.get(1), 1, 0, null);
        Long last = match(uno, tres, "bracket-2");
        result(last, 1, 0, null);
        assertThatThrownBy(() -> clear(semis.get(1)))
                .isInstanceOf(BusinessException.class).hasMessage("Quita antes el resultado de Uno – Tres");
        assertThatThrownBy(() -> custom.clearResult(league.getId(), last, member.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    @DisplayName("Por jornadas, quitar el resultado borra los puntos y quien lo quita se queda con su predicción")
    void clearingAMatchdayResult() {
        league(PoolFormat.MATCH_DAY);
        Long match = match(uno, dos, "Jornada 1");
        predict(admin, match, "X");
        predict(member, match, "1");
        result(match, 1, 0, null);
        assertThat(awarded(match)).contains(3);

        clear(match);

        assertThat(awarded(match)).containsOnlyNulls();
        predict(member, match, "2");
        assertThatThrownBy(() -> predict(admin, match, "1")).isInstanceOf(BusinessException.class)
                .hasMessageContaining("quitaste el resultado");
    }

    @Test
    @DisplayName("Con una fecha fija, un cruce con resultado ya no se puede predecir")
    void aPlayedTieIsClosedBeforeTheFixedDate() {
        List<Long> semis = bracketLeague();
        predictBracket(member, "Uno", "Tres", "Uno");
        result(semis.get(0), 0, 1, null);

        assertThatThrownBy(() -> predictBracket(member, "Dos", "Tres", "Dos")).isInstanceOf(BusinessException.class);
        predictBracket(member, "Uno", "Cuatro", "Cuatro");
        assertThatThrownBy(() -> predictBracket(admin, "Dos", "Tres", "Dos")).isInstanceOf(BusinessException.class);
        // Quitar el partido tampoco lo vuelve a abrir.
        assertThatThrownBy(() -> custom.deleteMatch(league.getId(), semis.get(0), admin.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    @DisplayName("Dos administradores que crean la final a la vez dejan una sola")
    void creatingTheFinalTwiceAtOnce() throws Exception {
        List<Long> semis = bracketLeague();
        result(semis.get(0), 1, 0, null);
        result(semis.get(1), 1, 0, null);

        int times = 6;
        CountDownLatch gate = new CountDownLatch(1);
        List<Future<Boolean>> calls = new ArrayList<>();
        try (var pool = Executors.newFixedThreadPool(times)) {
            for (int i = 0; i < times; i++) {
                calls.add(pool.submit(() -> {
                    gate.await();
                    try {
                        match(uno, tres, "bracket-2");
                        return true;
                    } catch (BusinessException e) {
                        return false;
                    }
                }));
            }
            gate.countDown();
            int created = 0;
            for (Future<Boolean> call : calls) if (call.get(60, TimeUnit.SECONDS)) created++;
            assertThat(created).isEqualTo(1);
        }
        assertThat(custom.matches(league.getId(), admin.getGoogleEmail()))
                .filteredOn(match -> "bracket-2".equals(match.round())).hasSize(1);
    }

    @Test
    @DisplayName("El grupo «a» es el grupo «A» que ya existe")
    void groupsIgnoreCase() {
        league = leagueService.createLeague(NewLeague.custom("Propia", admin.getGoogleEmail(), "Torneo",
                PoolFormat.FULL_BRACKET));
        custom.addTeam(league.getId(), admin.getGoogleEmail(), "Uno", "A", null);

        assertThat(custom.addTeam(league.getId(), admin.getGoogleEmail(), "Dos", "a", null).groupName()).isEqualTo("A");
        assertThat(custom.teams(league.getId(), admin.getGoogleEmail())).extracting("groupName").containsOnly("A");
    }

    /** Cuadro de cuatro con cierre en una fecha fija; devuelve sus dos semifinales. */
    private List<Long> bracketLeague() {
        league(PoolFormat.KNOCKOUTS_ONLY);
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.FIXED_DATE, 0,
                java.time.Instant.now().plus(5, java.time.temporal.ChronoUnit.DAYS));
        return List.of(match(uno, dos, "bracket-1"), match(tres, cuatro, "bracket-1"));
    }

    private void league(PoolFormat format) {
        league = leagueService.createLeague(NewLeague.custom("Propia", admin.getGoogleEmail(), "Torneo", format));
        membershipService.join(league.getId(), member.getGoogleEmail());
        uno = team("Uno");
        dos = team("Dos");
        tres = team("Tres");
        cuatro = team("Cuatro");
    }

    private Long team(String name) {
        return custom.addTeam(league.getId(), admin.getGoogleEmail(), name).getId();
    }

    private Long match(Long home, Long away, String round) {
        return custom.addMatch(league.getId(), admin.getGoogleEmail(),
                new CustomMatchRequest(home, away, LocalDateTime.now().plusDays(9), round)).id();
    }

    private void result(Long match, int home, int away, Long winner) {
        custom.setResult(league.getId(), match, admin.getGoogleEmail(), new CustomResultRequest(home, away, winner));
    }

    private MatchResponseDTO clear(Long match) {
        return custom.clearResult(league.getId(), match, admin.getGoogleEmail());
    }

    private List<String> teamsOf(Long match) {
        return custom.matches(league.getId(), admin.getGoogleEmail()).stream().filter(one -> one.id().equals(match))
                .flatMap(one -> java.util.stream.Stream.of(one.home(), one.away())).toList();
    }

    private void predict(UserAccount user, Long match, String sign) {
        matchPredictionService.saveMatchdayPredictions(user.getGoogleEmail(), league.getId(),
                List.of(MatchPredictionItemDTO.builder().matchId(match).sign(sign).build()));
    }

    private void predictBracket(UserAccount user, String first, String second, String champion) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setCustomRounds(List.of(List.of(first, second), List.of(champion)));
        data.setChampion(champion);
        predictionService.createPrediction(user.getGoogleEmail(), "Cuadro", data, league.getId());
    }

    private int points(UserAccount user) {
        return new TransactionTemplate(transactions).execute(status -> {
            Prediction prediction = predictions
                    .findByUserGoogleEmailAndEditionLeagueId(user.getGoogleEmail(), league.getId()).orElseThrow();
            return scoring.score(prediction).getTotal();
        });
    }

    private List<Integer> awarded(Long match) {
        return matchPredictions.findByMatchId(match).stream().map(one -> one.getPointsAwarded()).toList();
    }

    private UserAccount user() {
        String name = UUID.randomUUID().toString();
        return users.save(UserAccount.builder().googleEmail(name + "@test.invalid").googleName(name)
                .participantName(name).profileSetupCompleted(true).build());
    }
}
