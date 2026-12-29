package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PushPreferencesRequest;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.account.AccountDeletionService;
import app.porrapp.service.account.ProfileImageService;
import app.porrapp.service.board.BoardLeagueService;
import app.porrapp.service.league.LeagueFactory;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.LeaguePaymentService;
import app.porrapp.service.league.LeagueService;
import app.porrapp.service.notification.PushSubscriptionService;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.MatchPointsService;
import app.porrapp.service.prediction.MatchPredictionService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/** Dos cosas a la vez sobre la misma liga, con Postgres real: ni puntos viejos dados por buenos ni duplicados. */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class ConcurrentWritesIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private LeaderboardService leaderboard;
    @Autowired private MatchPointsService matchPoints;
    @Autowired private MatchPredictionService matchPredictionService;
    @Autowired private app.porrapp.service.prediction.FriendPredictionsService friendPredictions;
    @Autowired private LeaguePaymentService payments;
    @Autowired private LeagueMembershipService membershipService;
    @Autowired private LeagueService leagueService;
    @Autowired private AccountDeletionService accountDeletion;
    @Autowired private PushSubscriptionService pushSubscriptions;
    @Autowired private ProfileImageService profiles;
    @Autowired private BoardLeagueService boardLeagues;
    @Autowired private LeagueFactory leagueFactory;
    @Autowired private LeagueRepository leagues;
    @Autowired private CompetitionRepository competitions;
    @Autowired private TeamRepository teams;
    @Autowired private MatchRepository matches;
    @Autowired private EditionRepository editions;
    @Autowired private PredictionRepository predictions;
    @Autowired private MatchPredictionRepository matchPredictions;
    @Autowired private MembershipRepository memberships;
    @Autowired private UserAccountRepository users;
    @Autowired private PlatformTransactionManager transactions;
    @Autowired private JdbcTemplate jdbc;

    private final Instant soon = Instant.now().plus(3, ChronoUnit.DAYS);
    private Competition competition;
    private Team madrid;
    private Team betis;
    private UserAccount admin;

    @BeforeEach
    void setUp() {
        String key = UUID.randomUUID().toString().substring(0, 8);
        competition = competitions.save(Competition.builder().name("Liga " + key).externalId("con." + key).build());
        madrid = teams.save(Team.builder().name("Madrid " + key).build());
        betis = teams.save(Team.builder().name("Betis " + key).build());
        admin = user();
    }

    @Test
    @DisplayName("Un resultado que entra mientras se calcula la clasificación no queda tapado por el total de antes")
    void aResultDuringTheCalculationIsNotHiddenByTheOldTotal() throws Exception {
        Edition edition = league(PoolFormat.MATCH_DAY);
        Match first = match("Jornada 1", soon);
        Match second = match("Jornada 1", soon);
        predict(edition, admin, pick(first, "1"));
        predict(edition, admin, pick(second, "1"));
        finish(first);
        Long predictionId = prediction(edition, admin).getId();
        assertThat(jdbc.queryForObject("SELECT score_calculated_at IS NULL FROM predictions WHERE id = ?",
                Boolean.class, predictionId)).as("ya pendiente de calcular").isTrue();

        // Con la fila bloqueada, la clasificación lee y calcula, y se queda esperando para guardar sus puntos.
        try (var pool = Executors.newSingleThreadExecutor()) {
            Future<List<ParticipantScoreDTO>> reading = new TransactionTemplate(transactions).execute(status -> {
                jdbc.queryForList("SELECT id FROM predictions WHERE id = ? FOR UPDATE", predictionId);
                Future<List<ParticipantScoreDTO>> started = pool.submit(() -> leaderboard.getLeaderboard(leagueId(edition)));
                waitForABlocked("update predictions%");
                finish(second);
                return started;
            });
            assertThat(reading.get(30, TimeUnit.SECONDS)).hasSize(1);
        }

        assertThat(leaderboard.getLeaderboard(leagueId(edition)).getFirst().getTotal()).isEqualTo(6);
    }

    @Test
    @DisplayName("Marcar una cuota como pagada no devuelve a «calculada» una porra recién invalidada")
    void markingAPaymentTouchesOnlyItsColumns() {
        Edition edition = league(PoolFormat.MATCH_DAY);
        Match first = match("Jornada 1", soon);
        predict(edition, admin, pick(first, "1"));
        leaderboard.getLeaderboard(leagueId(edition));

        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            // Quien marca el pago ya tenía leída la porra; entretanto entra un resultado en otra transacción.
            assertThat(prediction(edition, admin).getScoreCalculatedAt()).isNotNull();
            inAnotherThread(() -> finish(first));
            payments.setPayment(leagueId(edition), admin.getId(), "PAID", admin);
        });

        Prediction after = prediction(edition, admin);
        assertThat(after.getPaid()).isTrue();
        assertThat(after.getPaymentMarkedBy().getId()).isEqualTo(admin.getId());
        assertThat(after.getScoreCalculatedAt()).isNull();
        assertThat(leaderboard.getLeaderboard(leagueId(edition)).getFirst().getTotal()).isEqualTo(3);
    }

    @Test
    @DisplayName("Unirse y predecir por primera vez varias veces a la vez acaba bien en todas")
    void repeatedJoinsAndFirstPredictionsAreIdempotent() throws Exception {
        Edition edition = league(PoolFormat.MATCH_DAY);
        Match first = match("Jornada 1", soon);
        UserAccount late = user();

        assertThat(atOnce(4, () -> {
            membershipService.join(leagueId(edition), late.getGoogleEmail());
            return "ok";
        })).containsOnly("ok");
        assertThat(memberships.countByLeagueId(leagueId(edition))).isEqualTo(2);

        assertThat(atOnce(4, () -> predict(edition, late, pick(first, "1")))).containsOnly("ok");
        assertThat(matchPredictions.findByPredictionId(prediction(edition, late).getId())).hasSize(1);
    }

    @Test
    @DisplayName("Con una plaza libre, dos altas a la vez no pasan del tope de miembros")
    void simultaneousJoinsRespectTheMemberLimit() throws Exception {
        Edition edition = league(PoolFormat.MATCH_DAY);
        for (int i = 0; i < 198; i++) membershipService.join(leagueId(edition), user().getGoogleEmail());
        List<UserAccount> waiting = List.of(user(), user(), user(), user());
        var next = new java.util.concurrent.atomic.AtomicInteger();

        List<String> results = atOnce(4, () -> attempt(() -> membershipService.join(leagueId(edition),
                waiting.get(next.getAndIncrement()).getGoogleEmail())));

        assertThat(results).filteredOn("ok"::equals).hasSize(1);
        assertThat(memberships.countByLeagueId(leagueId(edition))).isEqualTo(200);
    }

    @Test
    @DisplayName("Superviviente: dos elecciones a la vez en la misma jornada dejan una sola")
    void survivorKeepsOnePickPerRoundWithTwoPhones() throws Exception {
        Edition edition = league(PoolFormat.SURVIVOR);
        Team celta = teams.save(Team.builder().name("Celta " + UUID.randomUUID()).build());
        Team getafe = teams.save(Team.builder().name("Getafe " + UUID.randomUUID()).build());
        List<Match> round = List.of(match("Jornada 1", soon), match("Jornada 1", soon, celta, getafe));
        var next = new java.util.concurrent.atomic.AtomicInteger();

        atOnce(2, () -> predict(edition, admin, pick(round.get(next.getAndIncrement()), "1")));

        assertThat(matchPredictions.findByPredictionId(prediction(edition, admin).getId())).hasSize(1);
    }

    @Test
    @DisplayName("Superviviente: el mismo equipo en dos jornadas tampoco vale en un solo envío")
    void survivorRejectsTheSameTeamTwiceInOneRequest() {
        Edition edition = league(PoolFormat.SURVIVOR);
        Match first = match("Jornada 1", soon);
        Match second = match("Jornada 2", soon.plus(7, ChronoUnit.DAYS));

        assertThat(predict(edition, admin, pick(first, "1"), pick(second, "1"))).contains("Ya elegiste a Madrid");
        assertThat(predict(edition, admin, pick(first, "1"), pick(second, "2"))).isEqualTo("ok");
        // Cambiar la elección de la jornada 1 libera a su equipo para la 2 en el mismo envío.
        Team celta = teams.save(Team.builder().name("Celta " + UUID.randomUUID()).build());
        Match other = match("Jornada 1", soon, celta, teams.save(Team.builder().name("Getafe " + UUID.randomUUID()).build()));
        assertThat(predict(edition, admin, pick(other, "1"), pick(second, "1"))).isEqualTo("ok");
    }

    @Test
    @DisplayName("Repetir un envío cuya respuesta se perdió no lo duplica, y uno con un partido ya empezado no guarda nada")
    void lostResponsesAreHarmlessAndLateBatchesAreRejectedWhole() {
        Edition edition = league(PoolFormat.MATCH_DAY);
        Match open = match("Jornada 1", soon);
        Match started = match("Jornada 1", Instant.now().minusSeconds(1));

        assertThat(predict(edition, admin, pick(open, "1"))).isEqualTo("ok");
        assertThat(predict(edition, admin, pick(open, "1"))).isEqualTo("ok");
        assertThat(matchPredictions.findByPredictionId(prediction(edition, admin).getId())).hasSize(1);

        assertThat(predict(edition, admin, pick(open, "2"), pick(started, "1"))).contains("está bloqueada");
        assertThat(matchPredictions.findByPredictionId(prediction(edition, admin).getId()))
                .singleElement().satisfies(kept -> assertThat(kept.getPredictionSign()).isEqualTo("1"));
    }

    @Test
    @DisplayName("Un partido oficial cerrado que el proveedor retrasa sigue cerrado y a la vista; aplazado, se abre y se oculta")
    void aDelayedOfficialMatchStaysClosed() {
        for (PoolFormat format : List.of(PoolFormat.MATCH_DAY, PoolFormat.SURVIVOR)) {
            Edition edition = league(format);
            edition.setCreatedAt(Instant.now().minus(1, ChronoUnit.DAYS));
            editions.save(edition);
            UserAccount friend = user();
            membershipService.join(leagueId(edition), friend.getGoogleEmail());
            Match match = match("Jornada 1", soon);
            predict(edition, admin, pick(match, "1"));
            predict(edition, friend, pick(match, "2"));
            Instant kickOff = Instant.now().minus(1, ChronoUnit.MINUTES);
            match.setMatchDate(kickOff);
            match = matches.save(match);

            match.moveByProvider(kickOff.plus(30, ChronoUnit.MINUTES), Instant.now());
            match = matches.save(match);
            assertThat(predict(edition, admin, pick(match, "2"))).contains("está bloqueada");
            assertThat(friendSign(edition, match, friend)).isEqualTo("2");

            match.moveByProvider(kickOff.plus(2, ChronoUnit.DAYS), Instant.now());
            match = matches.save(match);
            assertThat(friendSign(edition, match, friend)).isNull();
            assertThat(predict(edition, admin, pick(match, "2"))).isEqualTo("ok");
        }
        assertThat(matches.existsByCompetitionIdAndPastDatesIsNotNull(competition.getId())).isTrue();
        assertThat(matches.findRegularPhase(competition.getId())).hasSize(2);
    }

    @Test
    @DisplayName("Se guarda cuándo se eligió: nunca en el futuro ni antes que lo que ya había")
    void theTimeOfTheChoiceIsKept() {
        Edition edition = league(PoolFormat.MATCH_DAY);
        Match match = match("Jornada 1", soon);
        long anHourAgo = Instant.now().minus(1, ChronoUnit.HOURS).toEpochMilli();

        MatchPredictionItemDTO late = pick(match, "1");
        late.setChosenAt(anHourAgo);
        predict(edition, admin, late);
        assertThat(chosenAt(edition, match)).isEqualTo(anHourAgo);

        MatchPredictionItemDTO future = pick(match, "2");
        future.setChosenAt(Instant.now().plus(1, ChronoUnit.DAYS).toEpochMilli());
        predict(edition, admin, future);
        long saved = chosenAt(edition, match);
        assertThat(saved).isBetween(anHourAgo + 1, System.currentTimeMillis());

        late.setSign("X");
        predict(edition, admin, late);
        assertThat(chosenAt(edition, match)).isEqualTo(saved);
        // La web de ayer no manda la hora.
        assertThat(predict(edition, admin, pick(match, "1"))).isEqualTo("ok");
        assertThat(chosenAt(edition, match)).isGreaterThanOrEqualTo(saved);
    }

    private long chosenAt(Edition edition, Match match) {
        return matchPredictionService.getMatchdayFixtures(admin.getGoogleEmail(), leagueId(edition), "").stream()
                .filter(fixture -> match.getId().equals(fixture.getMatchId())).findFirst().orElseThrow().getPredChosenAt();
    }

    @Test
    @DisplayName("Repetir la creación con otro nombre deja una sola liga, con el nombre nuevo")
    void aRepeatedCreationKeepsTheNewName() {
        String key = UUID.randomUUID().toString();
        League first = leagueFactory.create(admin, "Nombre viejo", League.KIND_POOL, key);

        assertThat(leagueFactory.repeated(admin, key, "Nombre nuevo")).get().extracting(League::getId).isEqualTo(first.getId());

        assertThat(leagues.findById(first.getId()).orElseThrow().getName()).isEqualTo("Nombre nuevo");
        assertThat(leagues.findByAdminUserId(admin.getId())).hasSize(1);
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = {"sale de una porra", "sale de una liga de juegos", "lo expulsan"})
    @DisplayName("A quien le están cediendo la liga no puede irse a la vez: la liga no se queda sin dueño dentro")
    void theNewOwnerCannotLeaveWhileReceivingTheLeague(String how) throws Exception {
        boolean board = how.endsWith("juegos");
        League league = leagueFactory.create(admin, "Liga cedida", board ? League.KIND_SCOREBOARD : League.KIND_POOL, null);
        if (!board) editions.save(Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.MATCH_DAY).build());
        Long id = league.getId();
        UserAccount heir = user();
        UserAccount helper = user();
        membershipService.join(id, heir.getGoogleEmail());
        membershipService.join(id, helper.getGoogleEmail());
        membershipService.setRole(id, helper.getId(), admin.getGoogleEmail(), "ADMIN");

        String answer = whileHolding(() -> membershipService.transferAdmin(id, heir.getId(), admin.getGoogleEmail()),
                () -> {
                    if (how.equals("lo expulsan")) membershipService.kick(id, heir.getId(), helper.getGoogleEmail());
                    else if (board) boardLeagues.leave(heir.getGoogleEmail(), id);
                    else membershipService.leave(id, heir.getGoogleEmail());
                });

        assertThat(answer).isNotEqualTo("ok");
        assertThat(memberships.existsById(new Membership.MembershipId(heir.getId(), id))).isTrue();
        assertThat(leagues.findById(id).orElseThrow().getAdminUserId()).isEqualTo(heir.getId());
    }

    @Test
    @DisplayName("Borrar la liga espera a quien sale o es expulsado sin tener ya bloqueadas sus predicciones")
    void deletingALeagueLocksItBeforeItsPredictions() throws Exception {
        Edition edition = league(PoolFormat.MATCH_DAY);
        UserAccount friend = user();
        membershipService.join(leagueId(edition), friend.getGoogleEmail());
        predict(edition, friend, pick(match("Jornada 1", soon), "1"));

        // Quien borra ya está esperando cuando la baja llega a sus predicciones: en otro orden, se bloquearían.
        try (var pool = Executors.newSingleThreadExecutor()) {
            Future<String> deleting = new TransactionTemplate(transactions).execute(status -> {
                leagues.findWithLockById(leagueId(edition)).orElseThrow();
                Future<String> started = pool.submit(() -> attempt(() ->
                        leagueService.deleteLeague(leagueId(edition), admin.getGoogleEmail())));
                waitForABlocked("%leagues%");
                membershipService.leave(leagueId(edition), friend.getGoogleEmail());
                return started;
            });
            assertThat(deleting.get(30, TimeUnit.SECONDS)).isEqualTo("ok");
        }
        assertThat(leagues.existsById(leagueId(edition))).isFalse();
    }

    @Test
    @DisplayName("Marcar un pago mientras expulsan a esa persona no acaba en interbloqueo")
    void markingAPaymentWaitsForTheKick() throws Exception {
        Edition edition = league(PoolFormat.MATCH_DAY);
        Long id = leagueId(edition);
        UserAccount friend = user();
        membershipService.join(id, friend.getGoogleEmail());
        predict(edition, friend, pick(match("Jornada 1", soon), "1"));

        // Quien expulsa ya tiene la liga y la porra; quien paga no puede haber tocado aún la membresía.
        try (var pool = Executors.newSingleThreadExecutor()) {
            Future<String> paying = new TransactionTemplate(transactions).execute(status -> {
                leagues.findWithLockById(id).orElseThrow();
                jdbc.queryForList("SELECT id FROM predictions WHERE user_id = ? FOR UPDATE", friend.getId());
                Future<String> started = pool.submit(() -> attempt(() ->
                        membershipService.setPayment(id, friend.getId(), admin.getGoogleEmail(), "PAID")));
                waitForABlocked("%");
                membershipService.kick(id, friend.getId(), admin.getGoogleEmail());
                return started;
            });
            assertThat(paying.get(30, TimeUnit.SECONDS)).isEqualTo("Membresía no encontrada");
        }
    }

    @Test
    @DisplayName("Avisos, nombre y foto cambiados a la vez se guardan todos")
    void accountChangesAtOnceKeepEachOther() {
        String email = admin.getGoogleEmail();
        String name = "N" + UUID.randomUUID().toString().substring(0, 8);

        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            // Quien apaga un aviso ya tenía leída la cuenta; entretanto se guardan otras tres cosas.
            assertThat(users.findByGoogleEmail(email)).isPresent();
            inAnotherThread(() -> pushSubscriptions.setPreferences(email,
                    new PushPreferencesRequest(false, null, null, null, null)));
            inAnotherThread(() -> profiles.updateParticipantName(email, name));
            inAnotherThread(() -> jdbc.update("UPDATE app_users SET avatar_key = 'clave' WHERE id = ?", admin.getId()));
            pushSubscriptions.setPreferences(email, new PushPreferencesRequest(null, null, null, false, null));
        });

        UserAccount after = users.findById(admin.getId()).orElseThrow();
        assertThat(after.isMatchRemindersEnabled()).as("recordatorio").isFalse();
        assertThat(after.isPokerAlertsEnabled()).as("póker").isFalse();
        assertThat(after.isMemberJoinedAlertsEnabled()).as("lo que nadie toca").isTrue();
        assertThat(after.getParticipantName()).isEqualTo(name);
        assertThat(after.getAvatarKey()).isEqualTo("clave");
    }

    @RepeatedTest(3)
    @DisplayName("Salir, expulsar, unirse, ceder, borrar la cuenta y borrar la liga a la vez no se bloquean entre sí")
    void membershipChangesAtOnceDoNotDeadlock() throws Exception {
        Edition edition = league(PoolFormat.MATCH_DAY);
        Long id = leagueId(edition);
        Match first = match("Jornada 1", soon);
        List<UserAccount> friends = List.of(user(), user(), user(), user(), user());
        for (UserAccount friend : friends.subList(0, 4)) {
            membershipService.join(id, friend.getGoogleEmail());
            predict(edition, friend, pick(first, "1"));
        }
        String owner = admin.getGoogleEmail();
        List<Runnable> actions = List.of(
                () -> membershipService.leave(id, friends.get(0).getGoogleEmail()),
                () -> membershipService.kick(id, friends.get(1).getId(), owner),
                () -> accountDeletion.deleteAccount(friends.get(2).getGoogleEmail()),
                () -> membershipService.kick(id, friends.get(2).getId(), owner),
                () -> membershipService.transferAdmin(id, friends.get(3).getId(), owner),
                () -> membershipService.leave(id, friends.get(3).getGoogleEmail()),
                () -> membershipService.join(id, friends.get(4).getGoogleEmail()),
                () -> leagueService.deleteLeague(id, owner));
        var next = new java.util.concurrent.atomic.AtomicInteger();

        List<String> results = atOnce(actions.size(), () -> {
            try {
                return attempt(actions.get(next.getAndIncrement()));
            } catch (org.springframework.dao.PessimisticLockingFailureException e) {
                return "interbloqueo";
            } catch (org.springframework.dao.DataAccessException e) {
                // Dos bajas de la misma persona: la segunda ya no encuentra las filas.
                return "repetida";
            }
        });

        assertThat(results).doesNotContain("interbloqueo");

        leagues.findById(id).ifPresent(league -> assertThat(memberships.existsById(
                new Membership.MembershipId(league.getAdminUserId(), id))).isTrue());
    }

    /** Lanza {@code second} cuando {@code first} ya está hecho y sin confirmar; devuelve cómo acaba {@code second}. */
    private String whileHolding(Runnable first, Runnable second) throws Exception {
        try (var pool = Executors.newSingleThreadExecutor()) {
            Future<String> started = new TransactionTemplate(transactions).execute(status -> {
                first.run();
                Future<String> call = pool.submit(() -> attempt(second));
                try {
                    // Si no espera, acaba enseguida: la comprobación de fuera dice que no debía.
                    call.get(2, TimeUnit.SECONDS);
                } catch (java.util.concurrent.TimeoutException e) {
                    // Esperando a la fila de la liga.
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
                return call;
            });
            return started.get(30, TimeUnit.SECONDS);
        }
    }

    private String friendSign(Edition edition, Match match, UserAccount friend) {
        return friendPredictions.getFriendPredictionsForMatch(admin.getGoogleEmail(), leagueId(edition), match.getId())
                .stream().filter(row -> friend.getId().equals(row.getUserId())).findFirst().orElseThrow().getSign();
    }

    /** Espera a que otra sesión se quede parada en un bloqueo con una orden que se parezca a {@code query}. */
    private void waitForABlocked(String query) {
        for (int i = 0; i < 200; i++) {
            // Dentro de una transacción la lista de sesiones se queda congelada si no se pide otra.
            jdbc.execute("SELECT pg_stat_clear_snapshot()");
            Integer blocked = jdbc.queryForObject("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'"
                    + " AND query ILIKE ?", Integer.class, query);
            if (blocked != null && blocked > 0) return;
            try {
                Thread.sleep(50);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }
        throw new AssertionError("Nadie se ha quedado esperando en: " + query);
    }

    private static void inAnotherThread(Runnable action) {
        try (var pool = Executors.newSingleThreadExecutor()) {
            pool.submit(action).get(30, TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static <T> List<T> atOnce(int times, Callable<T> call) throws Exception {
        CountDownLatch gate = new CountDownLatch(1);
        List<Future<T>> calls = new ArrayList<>();
        try (var pool = Executors.newFixedThreadPool(times)) {
            for (int i = 0; i < times; i++) {
                calls.add(pool.submit(() -> {
                    gate.await();
                    return call.call();
                }));
            }
            gate.countDown();
            List<T> results = new ArrayList<>();
            for (Future<T> one : calls) results.add(one.get(60, TimeUnit.SECONDS));
            return results;
        }
    }

    private static String attempt(Runnable action) {
        try {
            action.run();
            return "ok";
        } catch (BusinessException e) {
            return e.getMessage();
        }
    }

    private String predict(Edition edition, UserAccount user, MatchPredictionItemDTO... picks) {
        return attempt(() -> matchPredictionService.saveMatchdayPredictions(user.getGoogleEmail(), leagueId(edition),
                List.of(picks)));
    }

    private static MatchPredictionItemDTO pick(Match match, String sign) {
        return MatchPredictionItemDTO.builder().matchId(match.getId()).sign(sign).build();
    }

    private void finish(Match match) {
        Match current = matches.findById(match.getId()).orElseThrow();
        current.setHomeScore(1);
        current.setAwayScore(0);
        current.setFinished(true);
        current.setStatus(app.porrapp.model.MatchStatusNormalized.FINISHED);
        matchPoints.evaluatePredictionsForMatch(matches.save(current));
    }

    private Prediction prediction(Edition edition, UserAccount user) {
        return predictions.findByUserGoogleEmailAndEditionLeagueId(user.getGoogleEmail(), leagueId(edition)).orElseThrow();
    }

    private static Long leagueId(Edition edition) {
        return edition.getLeague().getId();
    }

    private Edition league(PoolFormat format) {
        League league = leagueFactory.create(admin, "Liga a la vez", League.KIND_POOL, null);
        return editions.save(Edition.builder().league(league).competition(competition).poolFormat(format).build());
    }

    private Match match(String round, Instant date) {
        return match(round, date, madrid, betis);
    }

    private Match match(String round, Instant date, Team home, Team away) {
        return matches.save(Match.builder().competition(competition).homeTeam(home).awayTeam(away).round(round)
                .matchDate(date).externalId(UUID.randomUUID().toString()).build());
    }

    private UserAccount user() {
        String name = UUID.randomUUID().toString();
        return users.save(UserAccount.builder().googleEmail(name + "@test.invalid").googleName(name)
                .participantName(name).profileSetupCompleted(true).build());
    }
}
