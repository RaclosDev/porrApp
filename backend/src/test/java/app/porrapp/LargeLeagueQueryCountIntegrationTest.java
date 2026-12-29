package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.dto.LeagueSummaryDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.model.UserAccount;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.service.league.LeagueSummaryService;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.league.LeagueClosure;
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

import java.time.Instant;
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
        properties = {"app.jwt.secret=shared-integration-test-secret-0123456789-abcdefghijklmnop",
                "spring.jpa.properties.hibernate.generate_statistics=true"})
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
    @Autowired private LeagueSummaryService summaryService;
    @Autowired private LeaderboardService leaderboardService;
    @Autowired private LeagueClosure leagueClosure;
    @Autowired private app.porrapp.service.prediction.MatchdayStatsService statsService;
    @Autowired private jakarta.persistence.EntityManagerFactory entityManagerFactory;
    @Autowired private app.porrapp.service.league.LeagueMembershipService membershipService;
    @Autowired private app.porrapp.service.league.LeagueService leagueService;
    @Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired private app.porrapp.repository.CompetitionTeamRepository competitionTeams;
    @Autowired private app.porrapp.service.prediction.MatchPredictionService predictionService;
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
                            ScoringRuleSet.builder().correctSignPoints(4).scorePrediction(0).build(), league.adminEmail())));
            assertPoints(league, members, games, 4);

            // Segunda: solo cambian los que acertaron el signo (2 de cada 3); los fallos siguen en 0 y no se tocan.
            all.add(measure("rescore " + members * games + " pronósticos (solo cambian los que acertaron el signo)",
                    () -> scoringService.updateScoring(league.league().getId(),
                            ScoringRuleSet.builder().correctSignPoints(6).scorePrediction(0).build(), league.adminEmail())));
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

    // ------------------------------------------------------------------ guardar una jornada

    @Test
    @DisplayName("Guardar una jornada escribe los pronósticos nuevos de golpe y los cambiados por lotes, con el mismo resultado")
    void savingAMatchdayDoesNotWriteRowByRow() {
        List<SqlCounting.Snapshot> created = new java.util.ArrayList<>();
        List<SqlCounting.Snapshot> changed = new java.util.ArrayList<>();
        for (int games : new int[]{5, 80}) {
            LargeLeagueFixture.Seeded league = fixture.league(2, 0, games, null, 0);
            UserAccount player = league.members().get(1);
            List<app.porrapp.dto.MatchPredictionItemDTO> items = new java.util.ArrayList<>();
            for (int i = 0; i < games; i++) {
                items.add(pick(league.upcoming().get(i).getId(), i % 4, i % 3));
            }

            sql.reset();
            int saved = predictionService.saveMatchdayPredictions(player.getGoogleEmail(), league.league().getId(), items);
            SqlCounting.Snapshot snapshot = sql.snapshot();
            log.info("[SQL] guardar jornada nueva de {} partidos: {}", games, snapshot);
            created.add(snapshot);
            assertThat(saved).isEqualTo(games);
            assertSaved(league, player, items);

            // Cambiar el marcador de todos, y vaciar los puntos (siguen sin jugarse): solo UPDATE.
            List<app.porrapp.dto.MatchPredictionItemDTO> changes = new java.util.ArrayList<>();
            for (int i = 0; i < games; i++) {
                changes.add(pick(league.upcoming().get(i).getId(), (i + 1) % 4, (i + 2) % 3));
            }
            sql.reset();
            saved = predictionService.saveMatchdayPredictions(player.getGoogleEmail(), league.league().getId(), changes);
            snapshot = sql.snapshot();
            log.info("[SQL] guardar jornada de {} partidos ya pronosticados: {}", games, snapshot);
            changed.add(snapshot);
            assertThat(saved).isEqualTo(games);
            assertSaved(league, player, changes);
        }
        for (int i = 0; i < 2; i++) {
            int games = i == 0 ? 5 : 80;
            // 80 partidos nuevos: las inserciones salen en una sola sentencia, no una por partido.
            assertThat(created.get(i).of("insert")).as("INSERT al guardar %d partidos nuevos", games).isLessThanOrEqualTo(2);
            assertThat(created.get(i).roundTrips()).as("viajes al guardar %d partidos nuevos", games)
                    .isEqualTo(created.get(0).roundTrips());
            assertThat(changed.get(i).roundTrips()).as("viajes al cambiar %d partidos", games)
                    .isLessThanOrEqualTo(changed.get(0).roundTrips() + games / BATCH + 1);
        }
    }

    private static app.porrapp.dto.MatchPredictionItemDTO pick(Long matchId, int home, int away) {
        return app.porrapp.dto.MatchPredictionItemDTO.builder().matchId(matchId).homeScore(home).awayScore(away).build();
    }

    private void assertSaved(LargeLeagueFixture.Seeded league, UserAccount player,
                             List<app.porrapp.dto.MatchPredictionItemDTO> items) {
        Map<Long, MatchPrediction> stored = new java.util.HashMap<>();
        matchPredictions.findWithMatchAndUserByEditionId(league.edition().getId()).stream()
                .filter(mp -> mp.getPrediction().getUser().getId().equals(player.getId()))
                .forEach(mp -> stored.put(mp.getMatch().getId(), mp));
        assertThat(stored).hasSize(items.size());
        for (app.porrapp.dto.MatchPredictionItemDTO item : items) {
            MatchPrediction mp = stored.get(item.getMatchId());
            assertThat(mp.getHomeScore()).isEqualTo(item.getHomeScore());
            assertThat(mp.getAwayScore()).isEqualTo(item.getAwayScore());
            assertThat(mp.getPredictionSign()).isEqualTo(item.getHomeScore() > item.getAwayScore() ? "1"
                    : item.getHomeScore().equals(item.getAwayScore()) ? "X" : "2");
            assertThat(mp.getPointsAwarded()).isNull();
            assertThat(mp.getIsExactScore()).isNull();
            assertThat(mp.getIsCorrectSign()).isNull();
            assertThat(mp.getScoringDetails()).isNull();
            // La hora de creación es la de ahora (sin desfase de zona horaria al escribir en bloque).
            assertThat(mp.getCreatedAt()).isBetween(Instant.now().minusSeconds(120), Instant.now().plusSeconds(5));
            assertThat(mp.getUpdatedAt()).isBetween(Instant.now().minusSeconds(120), Instant.now().plusSeconds(5));
        }
    }

    // ------------------------------------------------------------------ tope de miembros

    @Test
    @DisplayName("Una liga de predicciones admite 200 miembros por defecto (app.league.max-members) y el alta número 201 es un 409")
    void aPoolLeagueHasAGenerousMemberCap() {
        assertThat(org.springframework.test.util.ReflectionTestUtils.getField(membershipService, "maxMembers"))
                .isEqualTo(200);
        LargeLeagueFixture.Seeded league = fixture.league(2, 0);
        UserAccount late = fixture.user("Tardío");
        // Se rellena la liga hasta el tope con altas directas y la siguiente por el servicio se rechaza.
        for (int i = 2; i < 200; i++) {
            UserAccount filler = fixture.user("Relleno " + i);
            memberships.save(app.porrapp.model.Membership.builder()
                    .id(new app.porrapp.model.Membership.MembershipId(filler.getId(), league.league().getId()))
                    .user(filler).league(league.league()).role("MEMBER").build());
        }
        app.porrapp.exception.BusinessException full = org.junit.jupiter.api.Assertions.assertThrows(
                app.porrapp.exception.BusinessException.class,
                () -> membershipService.join(league.league().getId(), late.getGoogleEmail()));
        assertThat(full.getStatus().value()).isEqualTo(409);
        assertThat(full.getMessage()).isEqualTo("La liga está completa: admite 200 jugadores");
        assertThat(memberships.countByLeagueId(league.league().getId())).isEqualTo(200);
        // Quien ya es miembro puede repetir el alta sin error, y una liga más pequeña sigue admitiendo altas.
        membershipService.join(league.league().getId(), league.members().get(1).getGoogleEmail());
        LargeLeagueFixture.Seeded small = fixture.league(2, 0);
        membershipService.join(small.league().getId(), late.getGoogleEmail());
        assertThat(memberships.countByLeagueId(small.league().getId())).isEqualTo(3);
    }

    // ------------------------------------------------------------------ estadísticas de jornada

    @Test
    @DisplayName("Las estadísticas de jornada no cargan un pronóstico por fila: lo cargado no crece con los miembros, y la respuesta es la de siempre")
    void matchdayStatsDoNotLoadEveryPrediction() {
        org.hibernate.stat.Statistics statistics = entityManagerFactory.unwrap(org.hibernate.SessionFactory.class)
                .getStatistics();
        List<Long> loaded = new java.util.ArrayList<>();
        for (int members : new int[]{4, 30}) {
            int games = 40;
            LargeLeagueFixture.Seeded league = fixture.league(members, games);
            // Un miembro con solo el signo (en minúscula, como llegó), y otro que dice 0-0 en todo.
            jdbc.update("UPDATE pronosticos_partido SET home_score = NULL, away_score = NULL, prediction_sign = 'x'"
                    + " WHERE prediction_id = (SELECT id FROM predictions WHERE user_id = ? AND edition_id = ?)",
                    league.members().get(2).getId(), league.edition().getId());
            jdbc.update("UPDATE pronosticos_partido SET home_score = 0, away_score = 0, prediction_sign = 'X'"
                    + " WHERE prediction_id = (SELECT id FROM predictions WHERE user_id = ? AND edition_id = ?)",
                    league.members().get(3).getId(), league.edition().getId());

            sql.reset();
            statistics.clear();
            app.porrapp.dto.MatchdayStatsDTO stats = statsService.getStats(league.adminEmail(), league.league().getId());
            SqlCounting.Snapshot snapshot = sql.snapshot();
            long entities = statistics.getEntityLoadCount();
            log.info("[SQL] estadísticas de jornada con {} miembros y {} partidos: {}; entidades cargadas: {}",
                    members, games, snapshot, entities);
            loaded.add(entities);

            assertThat(stats).isEqualTo(expectedStats(league, members));
        }
        assertThat(loaded.get(1)).as("entidades cargadas con 30 miembros frente a 4").isEqualTo(loaded.get(0));
    }

    /** La respuesta esperada, recalculada aparte desde las filas guardadas, sin pasar por el servicio. */
    private app.porrapp.dto.MatchdayStatsDTO expectedStats(LargeLeagueFixture.Seeded league, int members) {
        record Row(Long matchId, Integer home, Integer away, String sign) { }
        List<Row> rows = jdbc.query("SELECT pp.match_id, pp.home_score, pp.away_score, pp.prediction_sign"
                + " FROM pronosticos_partido pp JOIN predictions p ON p.id = pp.prediction_id WHERE p.edition_id = ?",
                (rs, n) -> new Row(rs.getLong(1), (Integer) rs.getObject(2), (Integer) rs.getObject(3), rs.getString(4)),
                league.edition().getId());
        List<app.porrapp.dto.MatchdayStatsDTO.MatchStats> expected = new java.util.ArrayList<>();
        for (Match match : league.matches()) {
            int homeWins = 0, draws = 0, awayWins = 0, exact = 0, signHits = 0, total = 0;
            Map<String, Integer> scores = new java.util.TreeMap<>();
            for (Row row : rows) {
                if (!row.matchId().equals(match.getId())) continue;
                total++;
                String sign = row.home() != null ? (row.home() > row.away() ? "1" : row.home().equals(row.away()) ? "X" : "2")
                        : row.sign().toUpperCase();
                if (sign.equals("1")) homeWins++; else if (sign.equals("X")) draws++; else awayWins++;
                if (row.home() != null) scores.merge(row.home() + "-" + row.away(), 1, Integer::sum);
                if (row.home() != null && row.home() == 2 && row.away() == 1) exact++;
                if (sign.equals("1")) signHits++;
            }
            List<app.porrapp.dto.MatchdayStatsDTO.ScoreCount> top = scores.entrySet().stream()
                    .map(e -> new app.porrapp.dto.MatchdayStatsDTO.ScoreCount(
                            Integer.parseInt(e.getKey().split("-")[0]), Integer.parseInt(e.getKey().split("-")[1]), e.getValue()))
                    .sorted(java.util.Comparator.comparingInt(app.porrapp.dto.MatchdayStatsDTO.ScoreCount::count).reversed()
                            .thenComparingInt(app.porrapp.dto.MatchdayStatsDTO.ScoreCount::home)
                            .thenComparingInt(app.porrapp.dto.MatchdayStatsDTO.ScoreCount::away))
                    .limit(3).toList();
            expected.add(new app.porrapp.dto.MatchdayStatsDTO.MatchStats(match.getId(), match.getRound(),
                    match.getMatchDate(), match.getHomeTeam().getName(), match.getAwayTeam().getName(), null, null,
                    true, false, 2, 1, total, homeWins, draws, awayWins, top, exact, signHits, List.of(),
                    "FOOTBALL", "1"));
        }
        expected.sort(java.util.Comparator.comparing(
                        app.porrapp.dto.MatchdayStatsDTO.MatchStats::matchDate)
                .thenComparing(app.porrapp.dto.MatchdayStatsDTO.MatchStats::matchId));
        return new app.porrapp.dto.MatchdayStatsDTO(members, expected);
    }

    // ------------------------------------------------------------------ borrar una liga con competición propia

    @Test
    @DisplayName("Borrar una liga con competición propia borra sus partidos en bloque y no deja nada suelto")
    void deletingALeagueWithItsOwnCompetitionDeletesInBlock() {
        List<SqlCounting.Snapshot> measured = new java.util.ArrayList<>();
        for (int games : new int[]{20, 380}) {
            UserAccount admin = fixture.user("Creador " + games);
            UserAccount member = fixture.user("Miembro " + games);
            app.porrapp.model.League league = leagueService.createLeague(app.porrapp.service.league.NewLeague.custom(
                    "Mi torneo " + games, admin.getGoogleEmail(), "Torneo " + games, app.porrapp.model.PoolFormat.MATCH_DAY));
            Edition edition = editions.findByLeagueIdAndStatus(league.getId(), "ACTIVE").orElseThrow();
            Long competitionId = edition.getCompetition().getId();
            memberships.save(app.porrapp.model.Membership.builder()
                    .id(new app.porrapp.model.Membership.MembershipId(member.getId(), league.getId()))
                    .user(member).league(league).role("MEMBER").build());
            app.porrapp.model.Prediction prediction = predictions.save(app.porrapp.model.Prediction.builder()
                    .user(member).edition(edition).name(member.getParticipantName()).build());

            List<app.porrapp.model.Team> clubs = new java.util.ArrayList<>();
            for (int i = 0; i < 20; i++) {
                app.porrapp.model.Team club = teams.save(app.porrapp.model.Team.builder().name("Club " + games + " " + i)
                        .competition(competitions.getReferenceById(competitionId)).build());
                competitionTeams.save(app.porrapp.model.CompetitionTeam.builder()
                        .competition(competitions.getReferenceById(competitionId)).team(club).build());
                clubs.add(club);
            }
            List<Match> calendar = new java.util.ArrayList<>();
            for (int i = 0; i < games; i++) {
                calendar.add(Match.builder().competition(competitions.getReferenceById(competitionId))
                        .homeTeam(clubs.get(i % 20)).awayTeam(clubs.get((i + 1) % 20)).round("Jornada " + (i / 10 + 1))
                        .matchDate(Instant.now().plusSeconds(86400L * (i + 1))).finished(false)
                        .status(app.porrapp.model.MatchStatusNormalized.SCHEDULED)
                        .externalId("own-" + java.util.UUID.randomUUID()).build());
            }
            calendar = matches.saveAll(calendar);
            List<MatchPrediction> picks = new java.util.ArrayList<>();
            for (int i = 0; i < Math.min(games, 10); i++) {
                picks.add(MatchPrediction.builder().prediction(prediction).match(calendar.get(i))
                        .homeScore(1).awayScore(0).predictionSign("1").build());
            }
            matchPredictions.saveAll(picks);
            List<Long> matchIds = calendar.stream().map(Match::getId).toList();
            String ids = matchIds.stream().map(String::valueOf).collect(java.util.stream.Collectors.joining(","));
            assertThat(jdbc.queryForObject("SELECT count(*) FROM matches WHERE competition_id = ?", Long.class,
                    competitionId)).isEqualTo(games);

            sql.reset();
            leagueService.deleteLeague(league.getId(), admin.getGoogleEmail());
            SqlCounting.Snapshot snapshot = sql.snapshot();
            log.info("[SQL] borrar liga con competición propia de {} partidos: {}", games, snapshot);
            measured.add(snapshot);

            // Nada suelto: ni la liga, su edición, sus miembros y porras, ni su competición, sus equipos y partidos.
            assertThat(jdbc.queryForObject("SELECT count(*) FROM leagues WHERE id = ?", Long.class, league.getId())).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM editions WHERE league_id = ?", Long.class, league.getId())).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM memberships WHERE league_id = ?", Long.class, league.getId())).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM predictions WHERE id = ?", Long.class, prediction.getId())).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM competitions WHERE id = ?", Long.class, competitionId)).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM teams WHERE competition_id = ?", Long.class, competitionId)).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM competition_teams WHERE competition_id = ?", Long.class, competitionId)).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM matches WHERE competition_id = ?", Long.class, competitionId)).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM matches WHERE id IN (" + ids + ")", Long.class)).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM pronosticos_partido WHERE match_id IN (" + ids + ")", Long.class)).isZero();
            // Los datos de otras ligas siguen donde estaban.
            assertThat(jdbc.queryForObject("SELECT count(*) FROM app_users WHERE id IN (?, ?)", Long.class, admin.getId(), member.getId()))
                    .isEqualTo(2);
        }
        assertThat(measured.get(1).of("delete")).as("DELETE con 380 partidos frente a 20")
                .isEqualTo(measured.get(0).of("delete"));
        assertThat(measured.get(1).roundTrips()).as("viajes con 380 partidos frente a 20")
                .isEqualTo(measured.get(0).roundTrips());
    }

    // ------------------------------------------------------------------ resumen de mis ligas

    @Test
    @DisplayName("El resumen de mis ligas hace las mismas consultas con 1 liga que con 8, y da los mismos datos")
    void leagueSummaryDoesNotQueryPerLeague() {
        leagueSummaryMeasured(PredictionLockMode.PER_MATCH);
    }

    @Test
    @DisplayName("Lo mismo en ligas que cierran por jornada, que necesitan el calendario entero de cada competición")
    void leagueSummaryDoesNotQueryPerLeagueWhenLockingByRound() {
        leagueSummaryMeasured(PredictionLockMode.PER_ROUND);
    }

    @Test
    @DisplayName("El resumen dice que la liga ha terminado igual que LeagueClosure, también con todos los partidos jugados")
    void leagueSummaryFinishedAgreesWithTheClosure() {
        UserAccount me = fixture.user("Yo terminadas");
        LargeLeagueFixture.Seeded playing = fixture.league(3, 6, 4, me, 1);
        LargeLeagueFixture.Seeded played = fixture.league(3, 6, 0, me, 0);
        // Una competición que acaba de terminar con su final: sí cuenta como terminada.
        Match last = played.matches().get(played.matches().size() - 1);
        last.setRound("Final");
        matches.save(last);
        Instant now = Instant.now();

        Map<Long, LeagueSummaryDTO> byLeague = new java.util.HashMap<>();
        summaryService.summaries(me.getGoogleEmail()).forEach(summary -> byLeague.put(summary.groupId(), summary));
        for (LargeLeagueFixture.Seeded league : List.of(playing, played)) {
            Edition edition = editions.findByLeagueIdAndStatus(league.league().getId(), "ACTIVE").orElseThrow();
            assertThat(byLeague.get(league.league().getId()).finished())
                    .isEqualTo(leagueClosure.isFinished(edition, now));
        }
        assertThat(byLeague.get(playing.league().getId()).finished()).isFalse();
        assertThat(byLeague.get(played.league().getId()).pendingPredictions()).isZero();
    }

    private void leagueSummaryMeasured(PredictionLockMode lock) {
        List<SqlCounting.Snapshot> measured = new java.util.ArrayList<>();
        for (int count : new int[]{1, 8}) {
            UserAccount me = fixture.user("Yo " + count);
            List<LargeLeagueFixture.Seeded> mine = new java.util.ArrayList<>();
            for (int i = 0; i < count; i++) {
                // Cada liga, en su competición, con 4 partidos por jugar de los que yo he pronosticado (i % 3 + 1) de 4.
                LargeLeagueFixture.Seeded seeded = fixture.league(3, 6, 4, me, i % 3 + 1);
                Edition edition = editions.findById(seeded.edition().getId()).orElseThrow();
                edition.setLockMode(lock);
                editions.save(edition);
                mine.add(seeded);
            }
            // La clasificación de cada liga se guarda en caché 10 minutos: se mide con ella caliente, como en uso normal.
            List<LeagueSummaryDTO> warm = summaryService.summaries(me.getGoogleEmail());
            sql.reset();
            List<LeagueSummaryDTO> summaries = summaryService.summaries(me.getGoogleEmail());
            SqlCounting.Snapshot snapshot = sql.snapshot();
            log.info("[SQL] resumen de {} ligas ({}): {}", count, lock, snapshot);
            measured.add(snapshot);

            assertThat(summaries).isEqualTo(warm).hasSize(count);
            for (LargeLeagueFixture.Seeded league : mine) {
                int predictedUpcoming = mine.indexOf(league) % 3 + 1;
                List<ParticipantScoreDTO> ranking = leaderboardService.getLeaderboard(league.league().getId());
                ParticipantScoreDTO mineRow = ranking.stream()
                        .filter(row -> row.getName() != null && row.getName().equals(me.getParticipantName()))
                        .findFirst().orElseThrow();
                int rank = 1 + (int) ranking.stream().mapToInt(ParticipantScoreDTO::getTotal)
                        .filter(total -> total > mineRow.getTotal()).distinct().count();
                assertThat(summaries).usingRecursiveFieldByFieldElementComparatorIgnoringFields("nextLockAt")
                        .contains(new LeagueSummaryDTO(league.league().getId(), rank,
                        mineRow.getTotal(), ranking.size(), 4 - predictedUpcoming, false,
                        predictedUpcoming == 4, null, null));
            }
        }
        assertThat(measured.get(1).roundTrips()).as("consultas con 8 ligas frente a 1")
                .isEqualTo(measured.get(0).roundTrips());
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
