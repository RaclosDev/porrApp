package app.porrapp.service.tournament;

import app.porrapp.SharedPostgres;
import app.porrapp.model.Competition;
import app.porrapp.model.SeasonStanding;
import app.porrapp.model.Team;
import app.porrapp.repository.SeasonStandingRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest(properties = "spring.flyway.out-of-order=true")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers(disabledWithoutDocker = true)
class SeasonStandingPersistenceTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.rollback();

    private static final Instant NOW = Instant.parse("2027-01-28T23:00:00Z");

    @Autowired private TestEntityManager em;
    @Autowired private SeasonStandingRepository standings;

    @Test
    void keepsEachTableOfASeasonApartWithTheRankAndZoneOfEveryTeam() {
        Competition ligaMx = em.persist(Competition.builder().name("Liga MX congelada").externalId("mex.test").build());
        Team toluca = em.persist(Team.builder().name("Toluca congelado").build());
        Team america = em.persist(Team.builder().name("América congelado").build());

        standings.saveAll(List.of(
                new SeasonStanding(new SeasonStanding.Key(ligaMx.getId(), "2026 Torneo Apertura", toluca.getId()),
                        1, "direct", NOW),
                new SeasonStanding(new SeasonStanding.Key(ligaMx.getId(), "2026 Torneo Apertura", america.getId()),
                        9, "out", NOW),
                new SeasonStanding(new SeasonStanding.Key(ligaMx.getId(), "2027 Torneo Clausura", toluca.getId()),
                        3, "direct", NOW)));
        em.flush();
        em.clear();

        assertThat(standings.findFrozenTables(ligaMx.getId()))
                .containsExactlyInAnyOrder("2026 Torneo Apertura", "2027 Torneo Clausura");
        assertThat(standings.findByIdCompetitionId(ligaMx.getId()))
                .filteredOn(row -> row.getId().getTeamId().equals(america.getId()))
                .singleElement()
                .satisfies(row -> {
                    assertThat(row.getRank()).isEqualTo(9);
                    assertThat(row.getZoneKey()).isEqualTo("out");
                    assertThat(row.getFrozenAt()).isEqualTo(NOW);
                });
    }
}
