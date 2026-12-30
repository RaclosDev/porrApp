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
    @Autowired private app.porrapp.service.prediction.MatchdayStatsService stats;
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
    @DisplayName("Desde la segunda ronda solo descansa quien sale del último cruce, y solo si llegan impares")
    void byesOnlyWhereTheBracketHasThem() {
        // Con tres equipos, el que descansó juega la final: no puede volver a descansar.
        league(PoolFormat.KNOCKOUTS_ONLY);
        match(uno, dos, "bracket-1");
        match(tres, null, "bracket-1");
        assertThatThrownBy(() -> match(tres, null, "bracket-2"))
                .isInstanceOf(BusinessException.class).hasMessage("Tres no puede descansar: en esa ronda todos tienen rival");
        match(uno, tres, "bracket-2");

        // Con cinco, en la segunda ronda descansa el quinto; en la final, nadie.
        league(PoolFormat.KNOCKOUTS_ONLY);
        Long quinto = team("Cinco");
        match(uno, dos, "bracket-1");
        match(tres, cuatro, "bracket-1");
        match(quinto, null, "bracket-1");
        assertThatThrownBy(() -> match(uno, null, "bracket-2")).isInstanceOf(BusinessException.class)
                .hasMessage("Uno no puede descansar: descansa quien sale del último cruce del cuadro");
        match(quinto, null, "bracket-2");
        assertThatThrownBy(() -> match(uno, null, "bracket-2")).isInstanceOf(BusinessException.class)
                .hasMessage("En esa ronda ya descansa Cinco");
        match(uno, tres, "bracket-2");
        assertThatThrownBy(() -> match(quinto, null, "bracket-3")).isInstanceOf(BusinessException.class);
        match(uno, quinto, "bracket-3");

        // Si el del último cruce ya juega la ronda, descansa el que queda.
        league(PoolFormat.KNOCKOUTS_ONLY);
        Long otro = team("Cinco");
        match(uno, dos, "bracket-1");
        match(tres, cuatro, "bracket-1");
        match(otro, null, "bracket-1");
        match(uno, otro, "bracket-2");
        match(tres, null, "bracket-2");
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

    @Test
    @DisplayName("Cuadro completo: los grupos se guardan solos y el cuadro se rellena al crearse los cruces")
    void groupsAreSavedFirstAndTheBracketWhenItsTiesExist() {
        Long group = groupsLeague(PredictionLockMode.PER_ROUND, null);
        predictFull(member, List.of("Uno", "Dos"), null, null);
        date(group, LocalDateTime.now().minusHours(2));

        // El grupo A ya ha empezado: ni se cambia ni entra nadie nuevo.
        assertThatThrownBy(() -> predictFull(member, List.of("Dos", "Uno"), null, null))
                .isInstanceOf(BusinessException.class).hasMessage("El grupo A ya ha empezado y no se puede cambiar");
        assertThatThrownBy(() -> predictFull(admin, List.of("Uno", "Dos"), null, null))
                .isInstanceOf(BusinessException.class);
        result(group, 1, 0, null);
        int groups = points(member);
        assertThat(groups).isPositive();

        Long first = match(uno, cuatro, "bracket-1");
        match(tres, dos, "bracket-1");
        assertThatThrownBy(() -> predictFull(member, List.of("Dos", "Uno"), List.of("Uno", "Tres"), "Uno"))
                .isInstanceOf(BusinessException.class);
        predictFull(member, List.of("Uno", "Dos"), List.of("Uno", "Tres"), "Uno");

        int before = points(member);
        assertThat(before).isGreaterThanOrEqualTo(groups);
        result(first, 1, 0, null);
        assertThat(points(member)).isGreaterThan(before);
        // Empezada la primera ronda, el cuadro queda como estaba.
        assertThatThrownBy(() -> predictFull(member, List.of("Uno", "Dos"), List.of("Cuatro", "Tres"), "Tres"))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    @DisplayName("Con los grupos solos, el cuadro no se puede empezar cuando su primer cruce ya ha empezado")
    void theBracketCannotBeFilledOnceItsFirstTieStarted() {
        groupsLeague(PredictionLockMode.PER_MATCH, null);
        predictFull(member, List.of("Uno", "Dos"), null, null);
        Long first = match(uno, cuatro, "bracket-1");
        match(tres, dos, "bracket-1");
        date(first, LocalDateTime.now().minusHours(1));

        assertThatThrownBy(() -> predictFull(member, List.of("Uno", "Dos"), List.of("Uno", "Tres"), "Uno"))
                .isInstanceOf(BusinessException.class).hasMessage("Ese cruce ya ha empezado y no se puede cambiar");
    }

    @Test
    @DisplayName("Con una fecha fija, un grupo ya empezado tampoco se puede cambiar, pero el cuadro sí")
    void aFixedDateKeepsStartedGroupsAsTheyWere() {
        Long group = groupsLeague(PredictionLockMode.FIXED_DATE, java.time.Instant.now()
                .plus(5, java.time.temporal.ChronoUnit.DAYS));
        predictFull(member, List.of("Uno", "Dos"), null, null);
        predictFull(admin, List.of("Uno", "Dos"), null, null);
        date(group, LocalDateTime.now().minusHours(2));

        assertThatThrownBy(() -> predictFull(member, List.of("Dos", "Uno"), null, null))
                .isInstanceOf(BusinessException.class).hasMessage("El grupo A ya ha empezado y no se puede cambiar");
        match(uno, cuatro, "bracket-1");
        match(tres, dos, "bracket-1");
        predictFull(member, List.of("Uno", "Dos"), List.of("Uno", "Tres"), "Tres");
        // A quien movió la fecha solo se le queda como estaba ese grupo, no el cuadro.
        predictFull(admin, List.of("Uno", "Dos"), List.of("Uno", "Tres"), "Tres");
    }

    @Test
    @DisplayName("Cerrados los grupos y sin cruces, el administrador puede pasar a cierre por rondas para jugar el cuadro")
    void aLeagueClosedBeforeTheBracketCanMoveToRounds() {
        Long group = groupsLeague(PredictionLockMode.FIRST_MATCH, null);
        predictFull(member, List.of("Uno", "Dos"), null, null);
        assertThatThrownBy(() -> {
            // Con el grupo B sin empezar, volvería a abrirse.
            date(group, LocalDateTime.now().minusHours(2));
            custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_ROUND, 0, null);
        }).isInstanceOf(BusinessException.class);
        date(second, LocalDateTime.now().minusHours(1));

        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_ROUND, 0, null);
        match(uno, cuatro, "bracket-1");
        match(tres, dos, "bracket-1");
        predictFull(member, List.of("Uno", "Dos"), List.of("Uno", "Tres"), "Uno");
    }

    @Test
    @DisplayName("Con fecha fija se puede entrar con un grupo empezado: ese va vacío y sin puntos")
    void aFixedDateAdmitsNewPredictionsWithoutTheStartedGroups() {
        Long group = groupsLeague(PredictionLockMode.FIXED_DATE, inDays(20));
        date(group, LocalDateTime.now().minusHours(2));
        result(group, 1, 0, null);

        assertThatThrownBy(() -> predictFull(member, List.of("Uno", "Dos"), null, null))
                .isInstanceOf(BusinessException.class).hasMessage("El grupo A ya ha empezado y no se puede cambiar");
        assertThatThrownBy(() -> predict(member, java.util.Map.of(), List.of()))
                .isInstanceOf(BusinessException.class).hasMessage("Faltan grupos por completar");
        predict(member, java.util.Map.of("B", List.of("Tres", "Cuatro")), List.of());
        assertThat(points(member)).isZero();

        Long first = match(uno, cuatro, "bracket-1");
        match(tres, dos, "bracket-1");
        date(second, LocalDateTime.now().minusHours(1));
        // Entra con todos los grupos empezados: solo el cuadro.
        List<List<String>> bracket = List.of(List.of("Uno", "Tres"), List.of("Uno"));
        predict(admin, java.util.Map.of(), bracket);
        predict(member, java.util.Map.of("B", List.of("Tres", "Cuatro")), bracket);

        date(first, LocalDateTime.now().minusMinutes(5));
        assertThatThrownBy(() -> predict(member, java.util.Map.of("B", List.of("Tres", "Cuatro")),
                List.of(List.of("Cuatro", "Tres"), List.of("Tres")))).isInstanceOf(BusinessException.class);
    }

    @Test
    @DisplayName("Con fecha fija, quitar el partido o el resultado que cierra un grupo no lo reabre a quien lo quita")
    void aFixedDateDoesNotLetTheAdminReopenAGroup() {
        Long group = groupsLeague(PredictionLockMode.FIXED_DATE, inDays(20));
        predictFull(member, List.of("Uno", "Dos"), null, null);
        predictFull(admin, List.of("Uno", "Dos"), null, null);
        result(group, 0, 1, null);

        assertThatThrownBy(() -> custom.deleteMatch(league.getId(), group, admin.getGoogleEmail()))
                .isInstanceOf(BusinessException.class).hasMessageContaining("mantiene cerradas");
        clear(group);
        assertThatThrownBy(() -> predictFull(admin, List.of("Dos", "Uno"), null, null))
                .isInstanceOf(BusinessException.class).hasMessage("El grupo A ya ha empezado y no se puede cambiar");
        predictFull(member, List.of("Dos", "Uno"), null, null);
    }

    @Test
    @DisplayName("Con un cuadro hecho sobre el primer cruce se pueden añadir los demás, y queda por completar")
    void tiesCanStillBeAddedAfterSomeoneFilledThePartialBracket() {
        groupsLeague(PredictionLockMode.PER_ROUND, null);
        Long first = match(uno, cuatro, "bracket-1");
        predict(member, groupsBoth(), List.of(List.of("Uno")));

        Long other = match(tres, dos, "bracket-1");
        assertThat(rounds(member)).containsExactly(java.util.Arrays.asList("Uno", null),
                java.util.Collections.singletonList(null));
        assertThat(saved(member).getGroups()).isEqualTo(groupsBoth());
        assertThat(saved(member).getChampion()).isNull();
        // Y quitarlo: lo elegido en el otro cruce sigue.
        predict(member, groupsBoth(), List.of(List.of("Uno", "Dos"), List.of("Dos")));
        custom.deleteMatch(league.getId(), first, admin.getGoogleEmail());
        assertThat(rounds(member)).containsExactly(List.of("Dos"));
        assertThat(saved(member).getChampion()).isEqualTo("Dos");
        Long last = match(uno, cuatro, "bracket-1");
        predict(member, groupsBoth(), List.of(List.of("Dos", "Uno"), List.of("Uno")));

        // Empezado el cuadro, los cruces ya no se tocan: nadie podría completarlo.
        date(other, LocalDateTime.now().minusHours(1));
        assertThatThrownBy(() -> custom.deleteMatch(league.getId(), last, admin.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
        assertThat(rounds(member)).containsExactly(List.of("Dos", "Uno"), List.of("Uno"));
    }

    @Test
    @DisplayName("Con cuadros hechos no se añade un cruce que ya habría empezado: nadie podría completarlos")
    void aStartedTieIsNotAddedToAFilledBracket() {
        groupsLeague(PredictionLockMode.PER_MATCH, null);
        match(uno, cuatro, "bracket-1");
        predict(member, groupsBoth(), List.of(List.of("Uno")));

        assertThatThrownBy(() -> custom.addMatch(league.getId(), admin.getGoogleEmail(),
                new CustomMatchRequest(tres, dos, app.porrapp.util.AppTime.fromLocal(LocalDateTime.now().minusHours(1)), "bracket-1")))
                .isInstanceOf(BusinessException.class);
        assertThat(rounds(member)).containsExactly(List.of("Uno"));
    }

    @Test
    @DisplayName("Solo eliminatorias: con predicciones se añaden cruces mientras no haya empezado nada")
    void tiesCanStillBeAddedInAKnockoutOnlyLeague() {
        for (PredictionLockMode mode : List.of(PredictionLockMode.PER_ROUND, PredictionLockMode.PER_MATCH,
                PredictionLockMode.FIXED_DATE, PredictionLockMode.FIRST_MATCH)) {
            league(PoolFormat.KNOCKOUTS_ONLY);
            custom.setLockConfig(league.getId(), admin.getGoogleEmail(), mode, 0,
                    mode == PredictionLockMode.FIXED_DATE ? inDays(20) : null);
            Long first = match(uno, dos, "bracket-1");
            predict(member, null, List.of(List.of("Uno")));

            // Elegido en la final de un cuadro de un cruce: pasa su cruce, pero no es el campeón del grande.
            Long other = match(tres, cuatro, "bracket-1");
            assertThat(rounds(member)).as(mode.name()).containsExactly(java.util.Arrays.asList("Uno", null),
                    java.util.Collections.singletonList(null));
            assertThat(saved(member).getChampion()).isNull();
            // Con el cuadro de antes ya no se guarda; completo, sí.
            assertThatThrownBy(() -> predict(member, null, List.of(List.of("Dos"))))
                    .isInstanceOf(BusinessException.class);
            predict(member, null, List.of(List.of("Uno", "Tres"), List.of("Tres")));

            // Y quitar uno, hasta dejarlo vacío y volver a empezar.
            custom.deleteMatch(league.getId(), first, admin.getGoogleEmail());
            assertThat(rounds(member)).containsExactly(List.of("Tres"));
            custom.deleteMatch(league.getId(), other, admin.getGoogleEmail());
            assertThat(rounds(member)).isEmpty();
            assertThat(points(member)).isZero();
        }
    }

    @Test
    @DisplayName("Solo eliminatorias: lo elegido antes de añadir cruces no da los puntos de campeón ni de subcampeón")
    void aPartialBracketDoesNotScoreAsChampion() {
        league(PoolFormat.KNOCKOUTS_ONLY);
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.FIXED_DATE, 0, inDays(20));
        Long first = match(uno, dos, "bracket-1");
        predict(member, null, List.of(List.of("Uno")));
        Long other = match(tres, cuatro, "bracket-1");
        predict(admin, null, List.of(List.of("Uno", "Tres"), List.of("Uno")));

        result(first, 1, 0, null);
        int tie = points(member);
        assertThat(tie).isPositive().isEqualTo(points(admin));
        result(other, 1, 0, null);
        result(match(uno, tres, "bracket-2"), 1, 0, null);
        assertThat(points(member)).isEqualTo(tie).isLessThan(points(admin));
    }

    @Test
    @DisplayName("Solo eliminatorias: con un cruce jugado, empezado o cerrado, la primera ronda no cambia")
    void aStartedKnockoutKeepsItsTies() {
        for (PredictionLockMode mode : List.of(PredictionLockMode.PER_MATCH, PredictionLockMode.FIXED_DATE)) {
            for (boolean played : List.of(true, false)) {
                league(PoolFormat.KNOCKOUTS_ONLY);
                custom.setLockConfig(league.getId(), admin.getGoogleEmail(), mode, 0,
                        mode == PredictionLockMode.FIXED_DATE ? inDays(20) : null);
                Long first = match(uno, dos, "bracket-1");
                predict(member, null, List.of(List.of("Uno")));
                assertThatThrownBy(() -> custom.addMatch(league.getId(), admin.getGoogleEmail(),
                        new CustomMatchRequest(tres, cuatro, app.porrapp.util.AppTime.fromLocal(LocalDateTime.now().minusHours(1)), "bracket-1")))
                        .isInstanceOf(BusinessException.class);
                if (played) result(first, 1, 0, null);
                else date(first, LocalDateTime.now().minusHours(1));

                assertThatThrownBy(() -> match(tres, cuatro, "bracket-1")).as(mode + " " + played)
                        .isInstanceOf(BusinessException.class);
                assertThatThrownBy(() -> custom.deleteMatch(league.getId(), first, admin.getGoogleEmail()))
                        .isInstanceOf(BusinessException.class);
                assertThat(rounds(member)).containsExactly(List.of("Uno"));
            }
        }
    }

    @Test
    @DisplayName("Quien guarda mientras se añade un cruce no deja su cuadro con la forma de antes")
    void savingWhileATieIsAdded() throws Exception {
        league(PoolFormat.KNOCKOUTS_ONLY);
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_ROUND, 0, null);
        match(uno, dos, "bracket-1");

        CountDownLatch saved = new CountDownLatch(1);
        CountDownLatch commit = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<?> saving = pool.submit(() -> new TransactionTemplate(transactions).executeWithoutResult(status -> {
                predict(member, null, List.of(List.of("Uno")));
                saved.countDown();
                try {
                    commit.await(20, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }));
            assertThat(saved.await(20, TimeUnit.SECONDS)).isTrue();
            Future<Long> adding = pool.submit(() -> match(tres, cuatro, "bracket-1"));
            // Tiempo de sobra para que, sin esperar al otro, el cruce ya se hubiera creado.
            Thread.sleep(700);
            commit.countDown();
            saving.get(30, TimeUnit.SECONDS);
            adding.get(30, TimeUnit.SECONDS);
        }
        assertThat(rounds(member)).containsExactly(java.util.Arrays.asList("Uno", null),
                java.util.Collections.singletonList(null));
        assertThat(saved(member).getChampion()).isNull();
    }

    @Test
    @DisplayName("Con fecha fija, los demás ven cada grupo cerrado y nada de lo que sigue abierto")
    void aFixedDateShowsOthersOnlyWhatIsClosed() {
        Long group = groupsLeague(PredictionLockMode.FIXED_DATE, inDays(20));
        predict(member, groupsBoth(), List.of());
        Long id = predictions.findByUserGoogleEmailAndEditionLeagueId(member.getGoogleEmail(), league.getId())
                .orElseThrow().getId();

        // Nada cerrado: ni una por una ni en la lista.
        assertThatThrownBy(() -> predictionService.getPredictionData(id, admin.getGoogleEmail()))
                .isInstanceOf(BusinessException.class);
        assertThat(listed(admin)).isNull();

        date(group, LocalDateTime.now().minusHours(2));
        Long first = match(uno, cuatro, "bracket-1");
        match(tres, dos, "bracket-1");
        predict(member, groupsBoth(), List.of(List.of("Uno", "Tres"), List.of("Tres")));
        for (PredictionDataDTO seen : List.of(predictionService.getPredictionData(id, admin.getGoogleEmail()), listed(admin))) {
            assertThat(seen.getGroups()).isEqualTo(java.util.Map.of("A", List.of("Uno", "Dos")));
            assertThat(seen.getCustomRounds()).allSatisfy(round -> assertThat(round).containsOnlyNulls());
            assertThat(seen.getChampion()).isNull();
        }
        assertThat(stats.getVoters(admin.getGoogleEmail(), league.getId(), List.of(first))).isEmpty();
        assertThat(listed(member).getGroups()).isEqualTo(groupsBoth());

        // Empezado el primer cruce se cierra y se ve todo.
        date(first, LocalDateTime.now().minusMinutes(5));
        for (PredictionDataDTO seen : List.of(predictionService.getPredictionData(id, admin.getGoogleEmail()), listed(admin))) {
            assertThat(seen.getGroups()).isEqualTo(groupsBoth());
            assertThat(seen.getCustomRounds()).containsExactly(List.of("Uno", "Tres"), List.of("Tres"));
            assertThat(seen.getChampion()).isEqualTo("Tres");
        }
        assertThat(stats.getVoters(admin.getGoogleEmail(), league.getId(), List.of(first))).hasSize(1);
    }

    @Test
    @DisplayName("Un cruce no se borra mientras uno de sus equipos esté en una ronda posterior")
    void aTieIsNotDeletedBeforeTheLaterOnes() {
        List<Long> semis = bracketLeague();
        result(semis.get(0), 1, 0, null);
        Long last = match(uno, tres, "bracket-2");

        for (Long semi : semis) {
            assertThatThrownBy(() -> custom.deleteMatch(league.getId(), semi, admin.getGoogleEmail()))
                    .isInstanceOf(BusinessException.class).hasMessage("Elimina antes el cruce Uno – Tres");
        }
        custom.deleteMatch(league.getId(), last, admin.getGoogleEmail());
        custom.deleteMatch(league.getId(), semis.get(0), admin.getGoogleEmail());
        assertThat(custom.matches(league.getId(), admin.getGoogleEmail())).extracting("id").containsExactly(semis.get(1));
    }

    @Test
    @DisplayName("Sin cuadros rellenos, un cruce abierto se borra aunque el siguiente haya empezado, y ese sigue cerrado")
    void anOpenTieBeforeAStartedOneCanBeDeleted() {
        groupsLeague(PredictionLockMode.PER_MATCH, null);
        predict(member, groupsBoth(), List.of());
        Long open = match(uno, cuatro, "bracket-1");
        Long started = match(tres, dos, "bracket-1");
        date(started, LocalDateTime.now().minusHours(1));

        custom.deleteMatch(league.getId(), open, admin.getGoogleEmail());

        assertThat(custom.lockState(league.getId(), member.getGoogleEmail()).picks()).containsExactly(List.of(true));
        assertThatThrownBy(() -> predict(member, groupsBoth(), List.of(List.of("Tres"))))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    @DisplayName("Un cruce creado con la fecha mal se mueve o se borra mientras nadie haya rellenado el cuadro")
    void aTieWithAWrongDateIsFixedWhileNobodyFilledTheBracket() {
        for (PredictionLockMode mode : List.of(PredictionLockMode.PER_ROUND, PredictionLockMode.PER_MATCH,
                PredictionLockMode.FIXED_DATE)) {
            Long group = groupsLeague(mode, mode == PredictionLockMode.FIXED_DATE ? inDays(20) : null);
            predict(member, groupsBoth(), List.of());
            for (Long match : List.of(group, second)) date(match, LocalDateTime.now().minusDays(2));
            Long wrong = custom.addMatch(league.getId(), admin.getGoogleEmail(),
                    new CustomMatchRequest(uno, cuatro, app.porrapp.util.AppTime.fromLocal(LocalDateTime.now().minusDays(3)), "bracket-1")).id();

            date(wrong, LocalDateTime.now().plusDays(3));
            assertThat(custom.lockState(league.getId(), admin.getGoogleEmail()).picks()).as(mode.name())
                    .containsExactly(List.of(false));
            date(wrong, LocalDateTime.now().minusDays(3));
            custom.deleteMatch(league.getId(), wrong, admin.getGoogleEmail());
        }
    }

    @Test
    @DisplayName("Los votos son los de la casilla de cada cruce, aunque las semifinales se creen al revés")
    void votersFollowTheSlotNotTheCreationOrder() {
        String email = admin.getGoogleEmail();
        league(PoolFormat.KNOCKOUTS_ONLY);
        Long cinco = team("Cinco"), seis = team("Seis"), siete = team("Siete"), ocho = team("Ocho");
        custom.setLockConfig(league.getId(), email, PredictionLockMode.PER_MATCH, 0, null);
        List<Long> first = List.of(match(uno, dos, "bracket-1"), match(tres, cuatro, "bracket-1"),
                match(cinco, seis, "bracket-1"), match(siete, ocho, "bracket-1"));
        predict(member, null, List.of(List.of("Uno", "Tres", "Cinco", "Siete"), List.of("Uno", "Cinco"), List.of("Uno")));
        first.forEach(tie -> result(tie, 1, 0, null));
        Long below = match(cinco, siete, "bracket-2");
        Long above = match(uno, tres, "bracket-2");
        date(below, LocalDateTime.now().minusHours(1));

        assertThat(stats.getVoters(email, league.getId(), List.of(below, above)))
                .singleElement().satisfies(voters -> {
                    assertThat(voters.matchId()).isEqualTo(below);
                    assertThat(voters.home()).hasSize(1);
                });
    }

    @Test
    @DisplayName("Un cruce que ya enseñó las predicciones no se borra para crearlo de nuevo")
    void aTieAlreadySeenCannotBeRecreated() {
        league(PoolFormat.KNOCKOUTS_ONLY);
        custom.setLockConfig(league.getId(), admin.getGoogleEmail(), PredictionLockMode.PER_MATCH, 0, null);
        List<Long> semis = List.of(match(uno, dos, "bracket-1"), match(tres, cuatro, "bracket-1"));
        predictBracket(member, "Uno", "Tres", "Uno");
        semis.forEach(tie -> result(tie, 1, 0, null));
        Long last = match(uno, tres, "bracket-2");
        date(last, LocalDateTime.now().minusHours(1));
        date(last, LocalDateTime.now().plusDays(1));

        assertThatThrownBy(() -> custom.deleteMatch(league.getId(), last, admin.getGoogleEmail()))
                .isInstanceOf(BusinessException.class).hasMessageContaining("no se puede borrar");
    }

    private PredictionDataDTO listed(UserAccount viewer) {
        return new TransactionTemplate(transactions).execute(status -> predictionService
                .toPredictionDtoList(predictionService.getPredictionsByGroupId(league.getId()), viewer.getGoogleEmail())
                .stream().filter(one -> member.getId().equals(one.getUserId())).findFirst().orElseThrow().getData());
    }

    private static java.time.Instant inDays(int days) {
        return java.time.Instant.now().plus(days, java.time.temporal.ChronoUnit.DAYS);
    }

    private static java.util.Map<String, List<String>> groupsBoth() {
        return java.util.Map.of("A", List.of("Uno", "Dos"), "B", List.of("Tres", "Cuatro"));
    }

    private void predict(UserAccount user, java.util.Map<String, List<String>> groups, List<List<String>> bracket) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setGroups(groups);
        data.setCustomRounds(bracket);
        data.setChampion(bracket.isEmpty() ? null : bracket.get(bracket.size() - 1).get(0));
        predictionService.createPrediction(user.getGoogleEmail(), "Completo", data, league.getId());
    }

    private PredictionDataDTO saved(UserAccount user) {
        return predictions.findByUserGoogleEmailAndEditionLeagueId(user.getGoogleEmail(), league.getId())
                .orElseThrow().getBracketData();
    }

    private List<List<String>> rounds(UserAccount user) {
        return saved(user).getCustomRounds();
    }

    private Long second;

    /** Dos grupos con un partido cada uno, dentro de 9 días, y sin cruces. Devuelve el partido del grupo A. */
    private Long groupsLeague(PredictionLockMode mode, java.time.Instant lockDate) {
        String email = admin.getGoogleEmail();
        league = leagueService.createLeague(NewLeague.custom("Propia", email, "Torneo", PoolFormat.FULL_BRACKET));
        membershipService.join(league.getId(), member.getGoogleEmail());
        uno = custom.addTeam(league.getId(), email, "Uno", "A").getId();
        dos = custom.addTeam(league.getId(), email, "Dos", "A").getId();
        tres = custom.addTeam(league.getId(), email, "Tres", "B").getId();
        cuatro = custom.addTeam(league.getId(), email, "Cuatro", "B").getId();
        custom.setLockConfig(league.getId(), email, mode, 0, lockDate);
        Long group = match(uno, dos, "group");
        second = match(tres, cuatro, "group");
        return group;
    }

    private void date(Long match, LocalDateTime date) {
        custom.setMatchDate(league.getId(), match, admin.getGoogleEmail(), app.porrapp.util.AppTime.fromLocal(date));
    }

    private void predictFull(UserAccount user, List<String> groupA, List<String> first, String champion) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setGroups(java.util.Map.of("A", groupA, "B", List.of("Tres", "Cuatro")));
        data.setCustomRounds(first == null ? List.of() : List.of(first, List.of(champion)));
        data.setChampion(champion);
        predictionService.createPrediction(user.getGoogleEmail(), "Completo", data, league.getId());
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
                new CustomMatchRequest(home, away, app.porrapp.util.AppTime.fromLocal(LocalDateTime.now().plusDays(9)), round)).id();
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
