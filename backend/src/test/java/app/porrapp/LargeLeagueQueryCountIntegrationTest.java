package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.model.MatchPrediction;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.service.league.LeagueScoringService;
import app.porrapp.service.league.LeagueSetupService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Las operaciones cuyo coste crecía con el tamaño de la liga, medidas con dos tamaños de datos contra
 * PostgreSQL real y con el {@code application.properties} de producción. Se cuentan los viajes a la base de
 * datos (cada ejecución de una sentencia; un lote de JDBC es un solo viaje, por muchas filas que lleve),
 * no las estadísticas de Hibernate. Cada prueba comprueba también que el resultado es el de siempre.
 */
@SpringBootTest
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@Import(SqlCounting.class)
class LargeLeagueQueryCountIntegrationTest {

    private static final Logger log = LoggerFactory.getLogger(LargeLeagueQueryCountIntegrationTest.class);

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.integration();

    /** Filas por lote de JDBC en {@code application.properties}. */
    private static final int BATCH = 50;

    @MockitoBean private DataInitializer dataInitializer;
    @MockitoBean private TopScorerService topScorerService;
    @MockitoBean private SyncService syncService;

    @Autowired private SqlCounting.Counter sql;
    @Autowired private LeagueScoringService scoringService;
    @Autowired private MatchPredictionRepository matchPredictions;
    @Autowired private CompetitionRepository competitions;
    @Autowired private TeamRepository teams;
    @Autowired private MatchRepository matches;
    @Autowired private UserAccountRepository users;
    @Autowired private MembershipRepository memberships;
    @Autowired private EditionRepository editions;
    @Autowired private PredictionRepository predictions;
    @Autowired private LeagueSetupService leagueSetupService;

    private LargeLeagueFixture fixture;

    @BeforeAll
    void fixture() {
        fixture = new LargeLeagueFixture(competitions, teams, matches, users, memberships, editions, predictions,
                matchPredictions, leagueSetupService);
    }

    private SqlCounting.Snapshot measure(String what, Runnable operation) {
        sql.reset();
        operation.run();
        SqlCounting.Snapshot snapshot = sql.snapshot();
        log.info("[SQL] {}: {}", what, snapshot);
        return snapshot;
    }

    private <T> T measured(String what, Supplier<T> operation, List<SqlCounting.Snapshot> out) {
        sql.reset();
        T result = operation.get();
        SqlCounting.Snapshot snapshot = sql.snapshot();
        log.info("[SQL] {}: {}", what, snapshot);
        out.add(snapshot);
        return result;
    }

    // ------------------------------------------------------------------ cambiar la puntuación de una liga

    @Test
    @DisplayName("Cambiar la puntuación repunta por lotes: los viajes no crecen con los pronósticos, y los puntos son los de siempre")
    void changingTheScoringRepointsInBatches() {
        List<SqlCounting.Snapshot> all = new java.util.ArrayList<>();
        List<Integer> sizes = new java.util.ArrayList<>();
        List<Integer> changes = new java.util.ArrayList<>();
        for (int[] size : new int[][]{{4, 10}, {12, 40}}) {
            int members = size[0];
            int games = size[1];
            LargeLeagueFixture.Seeded league = fixture.league(members, games);

            // Primera puntuación: todos los pronósticos salen de «sin puntuar» y cambian.
            all.add(measure("rescore " + members * games + " pronósticos (todos cambian)",
                    () -> scoringService.updateScoring(league.league().getId(),
                            ScoringRuleSet.builder().correctSignPoints(4).build(), league.adminEmail())));
            assertPoints(league, members, games, 4);

            // Segunda: solo cambian los que acertaron el signo (2 de cada 3); los fallos siguen en 0 y no se tocan.
            all.add(measure("rescore " + members * games + " pronósticos (solo cambian los que acertaron el signo)",
                    () -> scoringService.updateScoring(league.league().getId(),
                            ScoringRuleSet.builder().correctSignPoints(6).build(), league.adminEmail())));
            assertPoints(league, members, games, 6);
            sizes.add(members * games);
            changes.add(members * games - members * games / 3);
        }
        for (int i = 0; i < sizes.size(); i++) {
            int picks = sizes.get(i);
            SqlCounting.Snapshot everyone = all.get(2 * i);
            SqlCounting.Snapshot some = all.get(2 * i + 1);
            assertThat(everyone.batchedRows()).as("filas en lotes, %d pronósticos", picks).isGreaterThanOrEqualTo(picks);
            assertThat(everyone.of("update")).as("UPDATE con %d pronósticos", picks)
                    .isLessThanOrEqualTo(picks / BATCH + 5);
            // Los fallos (1 de cada 3) siguen en 0 puntos con el mismo texto: Hibernate no los escribe.
            assertThat(some.batchedRows()).as("solo se escriben los pronósticos que cambian, %d", picks)
                    .isBetween((long) changes.get(i), (long) changes.get(i) + 4);
            assertThat(some.of("update")).isLessThanOrEqualTo(changes.get(i) / BATCH + 5);
        }
    }

    /** Exacto y signo acertado valen lo que la regla; el fallo, 0. */
    private void assertPoints(LargeLeagueFixture.Seeded league, int members, int games, int correctSign) {
        List<MatchPrediction> all = matchPredictions.findWithMatchAndUserByEditionId(league.edition().getId());
        assertThat(all).hasSize(members * games);
        Map<Long, Integer> memberIndex = new java.util.HashMap<>();
        for (int i = 0; i < members; i++) memberIndex.put(league.members().get(i).getId(), i);
        Map<Long, Integer> gameIndex = new java.util.HashMap<>();
        for (int i = 0; i < games; i++) gameIndex.put(league.matches().get(i).getId(), i);
        for (MatchPrediction mp : all) {
            int kind = (memberIndex.get(mp.getPrediction().getUser().getId()) + gameIndex.get(mp.getMatch().getId())) % 3;
            assertThat(mp.getPointsAwarded()).as("kind %d", kind).isEqualTo(kind == 2 ? 0 : correctSign);
            assertThat(mp.getIsExactScore()).isEqualTo(kind == 0);
            assertThat(mp.getIsCorrectSign()).isEqualTo(kind != 2);
            assertThat(mp.getScoringDetails()).isEqualTo(kind == 2 ? "Sin acierto en signo (0 pts)"
                    : "Acierto de signo 1X2 (" + correctSign + " pts)");
        }
    }
}
