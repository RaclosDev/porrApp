package app.porrapp.repository;

import app.porrapp.model.Competition;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.UserAccount;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.Edition;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.MatchPrediction;
import org.hibernate.SessionFactory;
import org.springframework.data.domain.PageRequest;
import app.porrapp.model.Match;
import app.porrapp.model.Team;
import app.porrapp.util.AppTime;
import app.porrapp.util.MatchRound;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.jdbc.Sql;
import app.porrapp.SharedPostgres;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** La consulta de una jornada contra Postgres real: devuelve lo mismo que filtrar la temporada en Java. */
@DataJpaTest(properties = "spring.flyway.out-of-order=true")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers(disabledWithoutDocker = true)
class MatchRepositoryTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.rollback();

    @Autowired
    private TestEntityManager em;

    @Autowired
    private MatchRepository matchRepository;

    @Autowired
    private CompetitionRepository competitionRepository;

    private List<Long> roundIds(Long competitionId, String round) {
        MatchRound.Lookup lookup = MatchRound.lookup(round);
        return matchRepository.findRoundCandidates(competitionId, lookup.names(), lookup.dayStart(),
                        lookup.dayEnd(), lookup.undated()).stream()
                .filter(m -> MatchRound.matches(m, round.trim()))
                .map(Match::getId)
                .toList();
    }

    private List<Long> seasonFilteredInJava(Long competitionId, String round) {
        return matchRepository.findByCompetitionIdOrderByMatchDateAsc(competitionId).stream()
                .filter(m -> MatchRound.matches(m, round.trim()))
                .map(Match::getId)
                .toList();
    }

    @Test
    @Sql("/legacy-laliga-fixtures.sql")
    void findsTheMatchesOfALeagueMatchdayWhateverTheCase() {
        Long laLiga = competitionRepository.findIdByExternalId("esp.1").orElseThrow();

        List<Long> jornada3 = roundIds(laLiga, "jornada 3");

        assertThat(jornada3).isNotEmpty().isEqualTo(seasonFilteredInJava(laLiga, "Jornada 3"));
        assertThat(roundIds(laLiga, "Jornada 99")).isEmpty();
    }

    @Test
    void findsGroupAndDateMatchdays() {
        Competition worldCup = competitionRepository.findByExternalId(Competition.WORLD_CUP_EXTERNAL_ID).orElseThrow();
        Team home = em.persist(Team.builder().name("Local A").build());
        Team away = em.persist(Team.builder().name("Visitante A").build());
        Instant day = AppTime.fromLocal(LocalDateTime.of(2026, 6, 20, 21, 0));
        Match groupA = em.persist(Match.builder().competition(worldCup).homeTeam(home).awayTeam(away)
                .groupName("A").externalId("t-group-a").matchDate(day).build());
        Match dated = em.persist(Match.builder().competition(worldCup).homeTeam(away).awayTeam(home)
                .externalId("t-dated").matchDate(day.plus(2, ChronoUnit.HOURS)).build());
        em.persist(Match.builder().competition(worldCup).homeTeam(home).awayTeam(away)
                .externalId("t-other-day").matchDate(day.plus(1, ChronoUnit.DAYS)).build());
        em.flush();

        assertThat(roundIds(worldCup.getId(), "Grupo A")).containsExactly(groupA.getId());
        assertThat(roundIds(worldCup.getId(), "Fecha 2026-06-20")).containsExactly(dated.getId());
        assertThat(roundIds(worldCup.getId(), "Fecha 2026-06-20"))
                .isEqualTo(seasonFilteredInJava(worldCup.getId(), "Fecha 2026-06-20"));
    }

    @Test
    void aByeOfACustomBracketIsNotAnOpenMatch() {
        UserAccount admin = em.persist(UserAccount.builder().googleEmail("bye@friends.test").googleName("Admin D")
                .participantName("Admin D").build());
        League league = em.persist(League.builder().name("Liga descanso").joinCode("BYE001").adminUser(admin).build());
        Competition custom = em.persist(Competition.builder().name("Cuadro descanso").externalId("t-bye")
                .ownerLeague(league).build());
        Competition official = em.persist(Competition.builder().name("Oficial sin rival").externalId("t-no-rival").build());
        Team home = em.persist(Team.builder().name("Local D").build());
        Team away = em.persist(Team.builder().name("Visitante D").build());
        em.persist(Match.builder().competition(custom).homeTeam(home).round("bracket-1").externalId("t-bye-1").build());
        em.persist(Match.builder().competition(official).homeTeam(home).round("sf").externalId("t-no-rival-1").build());
        em.flush();
        List<Long> both = List.of(custom.getId(), official.getId());

        assertThat(matchRepository.existsOpenInCompetitions(List.of(custom.getId()))).isFalse();
        assertThat(matchRepository.existsOpenInCompetitions(List.of(official.getId()))).isTrue();
        assertThat(matchRepository.findCompetitionIdsWithOpenMatches(both)).containsExactly(official.getId());

        em.persist(Match.builder().competition(custom).homeTeam(home).awayTeam(away).round("bracket-2")
                .externalId("t-bye-2").build());
        em.flush();
        assertThat(matchRepository.existsOpenInCompetitions(List.of(custom.getId()))).isTrue();
        assertThat(matchRepository.findCompetitionIdsWithOpenMatches(both))
                .containsExactlyInAnyOrder(custom.getId(), official.getId());
    }

    @Test
    void matchesAtTheSameTimeKeepTheirOrderWhenOneOfThemChanges() {
        Competition league = em.persist(Competition.builder().name("Mismo horario").externalId("t-order").build());
        Team home = em.persist(Team.builder().name("Local O").build());
        Team away = em.persist(Team.builder().name("Visitante O").build());
        Instant kickOff = Instant.now().minus(1, ChronoUnit.HOURS);
        List<Long> ids = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            ids.add(em.persist(Match.builder().competition(league).homeTeam(home).awayTeam(away).round("Jornada 1")
                    .externalId("t-order-" + i).matchDate(kickOff).finished(true).build()).getId());
        }
        em.flush();

        // Un gol en los primeros: Postgres mueve sus filas al final de la tabla.
        for (Long id : ids.subList(0, 2)) em.find(Match.class, id).setHomeScore(1);
        em.flush();
        em.clear();

        assertThat(matchRepository.findByCompetitionIdOrderByMatchDateAsc(league.getId())).extracting(Match::getId)
                .isEqualTo(ids);
        assertThat(matchRepository.findByCompetitionIdAndRoundOrderByMatchDateAsc(league.getId(), "Jornada 1"))
                .extracting(Match::getId).isEqualTo(ids);
        assertThat(roundIds(league.getId(), "Jornada 1")).isEqualTo(ids);
        assertThat(matchRepository.findRadarLast(league.getId(), PageRequest.of(0, 10))).extracting(Match::getId)
                .isEqualTo(ids);
    }

    @Autowired private MembershipRepository membershipRepository;
    @Autowired private MatchPredictionRepository matchPredictionRepository;

    private org.hibernate.stat.Statistics statistics() {
        var statistics = em.getEntityManager().getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();
        statistics.setStatisticsEnabled(true);
        statistics.clear();
        return statistics;
    }

    @Test
    void hidesMatchesOfCompetitionsNobodySyncs() {
        // Una competición antigua sin proveedor ni liga dueña: sus partidos se quedan sin resultado.
        var legacy = em.persist(Competition.builder().name("La Liga").build());
        Competition worldCup = competitionRepository.findByExternalId(Competition.WORLD_CUP_EXTERNAL_ID).orElseThrow();
        em.flush();

        assertThat(competitionRepository.findHiddenCompetitionIds())
                .contains(legacy.getId())
                .doesNotContain(worldCup.getId());
    }

    @Test
    void radarFiltersBeforeLimitingAndKeepsMissingTeams() {
        var competition = em.persist(Competition.builder().name("Radar test").build());
        var other = em.persist(Competition.builder().name("Other radar").build());
        var home = em.persist(Team.builder().name("Radar home").build());
        var placeholder = em.persist(Team.builder().name("Radar placeholder").nameEn("tBd").build());
        var now = AppTime.fromLocal(LocalDateTime.of(2040, 1, 1, 12, 0));
        for (int i = 1; i <= 200; i++) {
            em.persist(Match.builder().competition(competition).homeTeam(home).awayTeam(placeholder)
                    .matchDate(now.plus(i, ChronoUnit.HOURS)).build());
        }
        // Both placeholders are excluded even if their date would sort first.
        em.persist(Match.builder().competition(competition).homeTeam(placeholder).awayTeam(placeholder)
                .matchDate(now.plus(1, ChronoUnit.MINUTES)).build());
        em.persist(Match.builder().competition(other).matchDate(now.plus(2, ChronoUnit.MINUTES)).build());
        em.persist(Match.builder().competition(competition).status(MatchStatusNormalized.POSTPONED)
                .matchDate(now.plus(3, ChronoUnit.MINUTES)).build());
        var missingTeams = em.persist(Match.builder().competition(competition).status(null)
                .matchDate(now.plus(4, ChronoUnit.MINUTES)).build());
        var rival = em.persist(Team.builder().name("Radar away").build());
        var live = em.persist(Match.builder().competition(competition).homeTeam(home).awayTeam(rival)
                .status(MatchStatusNormalized.LIVE).finished(null).matchDate(now.minus(10, ChronoUnit.MINUTES)).build());
        // Sin rivales o con uno por definir no es un partido en juego, aunque el proveedor lo marque así.
        em.persist(Match.builder().competition(competition).homeTeam(home).awayTeam(placeholder)
                .status(MatchStatusNormalized.LIVE).matchDate(now.minus(5, ChronoUnit.MINUTES)).build());
        em.persist(Match.builder().competition(competition).status(MatchStatusNormalized.LIVE)
                .matchDate(now.minus(6, ChronoUnit.MINUTES)).build());
        var finished = em.persist(Match.builder().competition(competition).finished(true).matchDate(now).build());
        var undated = em.persist(Match.builder().competition(competition).finished(true).matchDate(null).build());
        em.flush(); em.clear();
        var stats = statistics();
        var next = matchRepository.findRadarNext(competition.getId(), now, MatchStatusNormalized.SCHEDULED, PageRequest.of(0, 5));
        assertThat(next).hasSize(5);
        assertThat(next.get(0).getId()).isEqualTo(missingTeams.getId());
        assertThat(next.get(1).getHomeTeam().getName()).isEqualTo("Radar home");
        assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
        assertThat(stats.getEntityLoadCount()).isLessThan(15);
        assertThat(matchRepository.findRadarLive(competition.getId(), now.minus(3, ChronoUnit.HOURS).minus(30, ChronoUnit.MINUTES), now.plus(20, ChronoUnit.MINUTES),
                List.of(MatchStatusNormalized.SCHEDULED, MatchStatusNormalized.LIVE, MatchStatusNormalized.PAUSED)))
                .extracting(Match::getId).containsExactly(live.getId());
        // PostgreSQL's descending null ordering remains the same as the previous derived query.
        assertThat(matchRepository.findRadarLast(competition.getId(), PageRequest.of(0, 5)))
                .extracting(Match::getId).containsExactly(undated.getId(), finished.getId());
    }

    @Test
    void membersAndFriendPredictionsAreLoadedInOneQueryPerLeague() {
        var competition = em.persist(Competition.builder().name("Friends test").build());
        var admin = em.persist(UserAccount.builder().googleEmail("admin@friends.test").googleName("Admin").participantName("Admin").build());
        var league = em.persist(League.builder().name("Friends league").joinCode("FRIEND").adminUser(admin).build());
        var other = em.persist(League.builder().name("Other league").joinCode("OTHERF").adminUser(admin).build());
        var edition = em.persist(Edition.builder().league(league).competition(competition).poolFormat(PoolFormat.MATCH_DAY).build());
        var otherEdition = em.persist(Edition.builder().league(other).competition(competition).poolFormat(PoolFormat.MATCH_DAY).build());
        var match = em.persist(Match.builder().competition(competition).build());
        for (int i = 0; i < 200; i++) {
            var user = em.persist(UserAccount.builder().googleEmail("friend" + i + "@test.com")
                    .googleName("Friend " + i).participantName("Friend " + i).build());
            em.persist(Membership.builder().id(new Membership.MembershipId(user.getId(), league.getId()))
                    .user(user).league(league).build());
            var prediction = em.persist(Prediction.builder().user(user).edition(i == 0 ? edition : otherEdition).name("Pick").build());
            em.persist(MatchPrediction.builder().prediction(prediction).match(match).predictionSign("X").build());
        }
        em.flush(); em.clear();
        var stats = statistics();
        var members = membershipRepository.findByLeagueId(league.getId());
        assertThat(members).hasSize(200);
        assertThat(members).allSatisfy(member -> assertThat(member.getUser().getParticipantName()).startsWith("Friend "));
        assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
        em.clear(); stats.clear();
        var predictions = matchPredictionRepository.findFriendsByMatchAndLeague(match.getId(), league.getId());
        assertThat(predictions).hasSize(1);
        assertThat(predictions.get(0).getPrediction().getUser().getParticipantName()).isEqualTo("Friend 0");
        assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
        assertThat(stats.getEntityLoadCount()).isLessThan(10);
    }
}
