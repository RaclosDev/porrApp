package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PredictionRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Import;
import app.porrapp.SharedPostgres;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers(disabledWithoutDocker = true)
@Import({PredictionService.class, BracketPredictionValidator.class,
        CustomBracketPredictionValidator.class, CustomLockService.class, ScoreInvalidationService.class})
class PredictionPersistenceTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.rollback();

    @Autowired private TestEntityManager em;
    @Autowired private PredictionService predictions;
    @Autowired private PredictionRepository repository;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    private app.porrapp.service.league.ScorerPickService scorerPickService;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    private SeasonStandingsService seasonStandingsService;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    private org.springframework.cache.CacheManager cacheManager;
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    private ReopeningGuard reopeningGuard;

    @Test
    void savingAgainUpdatesTheExistingPredictionAndPreservesItsPaymentRecord() {
        UserAccount owner = em.persist(UserAccount.builder().googleEmail("prediction@test.invalid")
                .googleName("Ana").participantName("Ana").build());
        Competition competition = em.getEntityManager().createQuery(
                "select c from Competition c where c.externalId = :id", Competition.class)
                .setParameter("id", Competition.WORLD_CUP_EXTERNAL_ID).getSingleResult();
        League league = em.persist(League.builder().name("Test League").joinCode("TESTSAVE")
                .adminUser(owner).build());
        Edition edition = em.persist(Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build());
        em.persist(Membership.builder().id(new Membership.MembershipId(owner.getId(), league.getId()))
                .user(owner).league(league).paymentStatus("PAID").build());
        em.flush();

        Prediction first = predictions.createPrediction(owner.getGoogleEmail(), "First", new PredictionDataDTO(), league.getId());
        first.setPaymentMarkedBy(owner);
        first.setPaymentAmount(new BigDecimal("10.00"));
        first.setScoreCalculatedAt(Instant.now());
        em.flush();
        em.refresh(first);
        Long firstId = first.getId();
        Instant createdAt = first.getCreatedAt();
        em.clear();

        PredictionDataDTO changed = new PredictionDataDTO();
        changed.setScorer("España");
        Prediction saved = predictions.createPrediction(owner.getGoogleEmail(), "Updated", changed, league.getId());
        em.flush();
        em.clear();

        Prediction reloaded = repository.findById(saved.getId()).orElseThrow();
        assertThat(reloaded.getId()).isEqualTo(firstId);
        assertThat(reloaded.getCreatedAt()).isEqualTo(createdAt);
        assertThat(reloaded.getName()).isEqualTo("Updated");
        assertThat(reloaded.getBracketData().getScorer()).isEqualTo("España");
        assertThat(reloaded.getPaymentStatus()).isEqualTo("PAID");
        assertThat(reloaded.getPaymentMarkedBy().getId()).isEqualTo(owner.getId());
        assertThat(reloaded.getPaymentAmount()).isEqualByComparingTo("10.00");
        assertThat(reloaded.getScoreCalculatedAt()).isNull();
        assertThat(repository.findByEditionLeagueId(league.getId())).hasSize(1);
    }

    /** Dos móviles con el mismo cuadro: el que no ha visto el último guardado no lo pisa. */
    @Test
    void aBracketEditedOverAnOlderSaveIsRejected() {
        UserAccount owner = em.persist(UserAccount.builder().googleEmail("dos-moviles@test.invalid")
                .googleName("Ana").participantName("Ana").build());
        Competition competition = em.getEntityManager().createQuery(
                "select c from Competition c where c.externalId = :id", Competition.class)
                .setParameter("id", Competition.WORLD_CUP_EXTERNAL_ID).getSingleResult();
        League league = em.persist(League.builder().name("Dos").joinCode("TESTTWO234").adminUser(owner).build());
        em.persist(Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build());
        em.persist(Membership.builder().id(new Membership.MembershipId(owner.getId(), league.getId()))
                .user(owner).league(league).build());
        em.flush();
        long now = Instant.now().toEpochMilli();
        long first = now - 5000;
        long other = now - 4000;

        assertThat(save(owner, league, "Primera", first, List.of())).isEqualTo(first);
        assertThat(save(owner, league, "Otro móvil", other, List.of(first))).isEqualTo(other);
        assertThatThrownBy(() -> save(owner, league, "Vieja", now - 3000, List.of(first)))
                .isInstanceOfSatisfying(app.porrapp.exception.BusinessException.class,
                        e -> assertThat(e.getStatus().value()).isEqualTo(409));
        assertThat(name(league)).isEqualTo("Otro móvil");

        // Sabiendo que existe el otro, o repitiendo un envío propio cuya respuesta se perdió, se guarda.
        long mine = save(owner, league, "La mía", now - 2000, List.of(other));
        assertThat(save(owner, league, "Repetida", now - 1000, List.of(other, mine))).isEqualTo(now - 1000);
        // Una copia antigua de la web no manda nada: como siempre.
        save(owner, league, "Antigua", null, null);
        assertThat(name(league)).isEqualTo("Antigua");

        // Un guardado de antes de apuntarse la fecha es el cero.
        repository.findByEditionLeagueId(league.getId()).getFirst().setBracketChosenAt(null);
        em.flush();
        assertThatThrownBy(() -> save(owner, league, "Sin ver", now, List.of(mine)))
                .isInstanceOf(app.porrapp.exception.BusinessException.class);
        save(owner, league, "Vista", now, List.of(0L));
        assertThat(name(league)).isEqualTo("Vista");
    }

    private long save(UserAccount owner, League league, String name, Long chosenAt, List<Long> knownSaves) {
        PredictionDataDTO data = new PredictionDataDTO();
        data.setChosenAt(chosenAt);
        data.setKnownSaves(knownSaves);
        Prediction saved = predictions.createPrediction(owner.getGoogleEmail(), name, data, league.getId());
        long at = saved.getBracketChosenAt().toEpochMilli();
        em.flush();
        em.clear();
        assertThat(repository.findById(saved.getId()).orElseThrow().getBracketChosenAt().toEpochMilli()).isEqualTo(at);
        return at;
    }

    private String name(League league) {
        em.clear();
        return repository.findByEditionLeagueId(league.getId()).getFirst().getName();
    }

    @Test
    void bulkDeletesRemoveOnlyThePredictionsOfThatUserAndLeague() {
        Competition competition = em.getEntityManager().createQuery(
                "select c from Competition c where c.externalId = :id", Competition.class)
                .setParameter("id", Competition.WORLD_CUP_EXTERNAL_ID).getSingleResult();
        UserAccount ana = em.persist(UserAccount.builder().googleEmail("ana-bulk@test.invalid")
                .googleName("Ana").participantName("AnaBulk").build());
        UserAccount bea = em.persist(UserAccount.builder().googleEmail("bea-bulk@test.invalid")
                .googleName("Bea").participantName("BeaBulk").build());
        League first = em.persist(League.builder().name("Primera").joinCode("BULKONE234").adminUser(ana).build());
        League second = em.persist(League.builder().name("Segunda").joinCode("BULKTWO234").adminUser(ana).build());
        Edition firstEdition = em.persist(Edition.builder().league(first).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build());
        Edition secondEdition = em.persist(Edition.builder().league(second).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build());
        for (UserAccount user : new UserAccount[] {ana, bea}) {
            for (Edition edition : new Edition[] {firstEdition, secondEdition}) {
                em.persist(Prediction.builder().user(user).edition(edition).name(user.getParticipantName())
                        .paymentStatus("PENDING").createdAt(Instant.now()).build());
            }
        }
        em.flush();

        assertThat(repository.deleteByUserIdAndLeagueId(ana.getId(), first.getId())).isEqualTo(1);
        em.clear();
        assertThat(repository.findByEditionLeagueId(first.getId())).extracting(p -> p.getUser().getId())
                .containsExactly(bea.getId());
        assertThat(repository.findByEditionLeagueId(second.getId())).hasSize(2);
        assertThat(repository.existsByEditionLeagueId(first.getId())).isTrue();

        assertThat(repository.deleteByLeagueId(second.getId())).isEqualTo(2);
        em.clear();
        assertThat(repository.existsByEditionLeagueId(second.getId())).isFalse();
        assertThat(repository.findByEditionLeagueId(first.getId())).hasSize(1);
    }

    @Test
    void seasonLeaguesKeepTheirPhasesStandingsPicksAndPoints() {
        UserAccount owner = em.persist(UserAccount.builder().googleEmail("season@test.invalid")
                .googleName("Ana").participantName("AnaSeason").build());
        Competition competition = em.getEntityManager().createQuery(
                "select c from Competition c where c.externalId = :id", Competition.class)
                .setParameter("id", Competition.WORLD_CUP_EXTERNAL_ID).getSingleResult();
        League league = em.persist(League.builder().name("Temporada").joinCode("SEASON2345").adminUser(owner).build());
        Edition edition = em.persist(Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.SEASON)
                .seasonPhases(java.util.EnumSet.of(app.porrapp.model.SeasonPhase.STANDINGS,
                        app.porrapp.model.SeasonPhase.KNOCKOUTS)).build());
        PredictionDataDTO data = new PredictionDataDTO();
        data.setStandings(java.util.Map.of("", java.util.Map.of("direct", java.util.List.of(3L, 1L))));
        Prediction prediction = em.persist(Prediction.builder().user(owner).edition(edition).name("Zonas")
                .bracketData(data).standingsPoints(6).paymentStatus("PENDING").createdAt(Instant.now()).build());
        Edition plain = em.persist(Edition.builder().league(em.persist(League.builder().name("Normal")
                .joinCode("PLAIN23456").adminUser(owner).build())).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build());
        em.flush();
        em.clear();

        Edition reloaded = em.find(Edition.class, edition.getId());
        assertThat(reloaded.getPoolFormat()).isEqualTo(PoolFormat.SEASON);
        assertThat(reloaded.getSeasonPhases()).containsExactly(app.porrapp.model.SeasonPhase.STANDINGS,
                app.porrapp.model.SeasonPhase.KNOCKOUTS);
        assertThat(em.find(Edition.class, plain.getId()).getSeasonPhases()).isEmpty();
        Prediction saved = repository.findById(prediction.getId()).orElseThrow();
        assertThat(saved.getStandingsPoints()).isEqualTo(6);
        assertThat(saved.getBracketData().getStandings()).isEqualTo(java.util.Map.of("",
                java.util.Map.of("direct", java.util.List.of(3L, 1L))));
    }
}
