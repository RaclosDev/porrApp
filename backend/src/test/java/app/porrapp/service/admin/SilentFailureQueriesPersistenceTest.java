package app.porrapp.service.admin;

import app.porrapp.SharedPostgres;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.PushDeliveryRetry;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.PushDeliveryRetryRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest(properties = "spring.flyway.out-of-order=true")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers(disabledWithoutDocker = true)
@Import(SchedulerLockReader.class)
class SilentFailureQueriesPersistenceTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.rollback();

    private static final Instant NOW = Instant.parse("2026-12-20T09:05:00Z");

    @Autowired private TestEntityManager em;
    @Autowired private PushDeliveryRetryRepository deliveries;
    @Autowired private MatchRepository matches;
    @Autowired private MatchPredictionRepository matchPredictions;
    @Autowired private SchedulerLockReader locks;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void findsOnlyThePeopleWhoseDevicesConfirmNothing() {
        Instant since = NOW.minus(7, ChronoUnit.DAYS);
        Instant settled = NOW.minus(1, ChronoUnit.HOURS);
        Instant yesterday = NOW.minus(1, ChronoUnit.DAYS);

        PushSubscription silent = device("silent");
        for (int i = 0; i < 3; i++) delivery(silent, "s" + i, true, yesterday, null);

        // Tiene un dispositivo que ya no responde y otro que sí: los avisos le llegan.
        PushSubscription dead = device("reached");
        PushSubscription alive = em.persist(PushSubscription.builder().user(dead.getUser())
                .endpoint("https://web.push.apple.com/" + UUID.randomUUID()).p256dh("key").auth("auth").build());
        for (int i = 0; i < 3; i++) delivery(dead, "d" + i, true, yesterday, null);
        delivery(alive, "d0", true, yesterday, yesterday.plusSeconds(5));

        // Dos avisos sin confirmar pueden ser un móvil apagado.
        PushSubscription few = device("few");
        for (int i = 0; i < 2; i++) delivery(few, "f" + i, true, yesterday, null);

        // El mismo aviso a dos dispositivos cuenta una vez.
        PushSubscription twin = device("twin");
        PushSubscription twinTablet = em.persist(PushSubscription.builder().user(twin.getUser())
                .endpoint("https://web.push.apple.com/" + UUID.randomUUID()).p256dh("key").auth("auth").build());
        delivery(twin, "t0", true, yesterday, null);
        delivery(twinTablet, "t0", true, yesterday, null);
        delivery(twin, "t1", true, yesterday, null);

        // Un dispositivo antiguo que no manda acuses no dice nada.
        PushSubscription untracked = device("untracked");
        for (int i = 0; i < 3; i++) delivery(untracked, "u" + i, false, yesterday, null);

        // Demasiado reciente o demasiado antiguo para contar.
        PushSubscription recent = device("recent");
        for (int i = 0; i < 3; i++) delivery(recent, "r" + i, true, NOW.minus(10, ChronoUnit.MINUTES), null);
        PushSubscription old = device("old");
        for (int i = 0; i < 3; i++) delivery(old, "o" + i, true, NOW.minus(8, ChronoUnit.DAYS), null);
        em.flush();

        assertThat(deliveries.findUserIdsWithoutAnyReceipt(since, settled, 3))
                .containsExactly(silent.getUser().getId());
    }

    @Test
    void countsMatchesOfThoseCompetitionsThatStartedAndAreStillOpen() {
        Competition followed = em.persist(Competition.builder().name("Vigilada").build());
        Competition other = em.persist(Competition.builder().name("Sin liga").build());
        Instant since = NOW.minus(14, ChronoUnit.DAYS);
        Instant before = NOW.minus(6, ChronoUnit.HOURS);

        match(followed, MatchStatusNormalized.SCHEDULED, NOW.minus(8, ChronoUnit.HOURS));
        match(followed, MatchStatusNormalized.LIVE, NOW.minus(7, ChronoUnit.HOURS));
        match(followed, null, NOW.minus(9, ChronoUnit.HOURS));
        // Cerrado, aplazado, aún en plazo, demasiado antiguo o de otra competición: no cuentan.
        match(followed, MatchStatusNormalized.FINISHED, NOW.minus(8, ChronoUnit.HOURS));
        match(followed, MatchStatusNormalized.POSTPONED, NOW.minus(8, ChronoUnit.HOURS));
        match(followed, MatchStatusNormalized.SCHEDULED, NOW.minus(2, ChronoUnit.HOURS));
        match(followed, MatchStatusNormalized.SCHEDULED, NOW.minus(20, ChronoUnit.DAYS));
        match(other, MatchStatusNormalized.SCHEDULED, NOW.minus(8, ChronoUnit.HOURS));
        em.flush();

        assertThat(matches.countStartedAndNotClosed(List.of(followed.getId()), since, before)).isEqualTo(3);
    }

    @Test
    void countsPredictionsOfFinishedMatchesThatHaveNoPoints() {
        Instant since = NOW.minus(14, ChronoUnit.DAYS);
        Instant before = NOW.minus(12, ChronoUnit.HOURS);
        long already = matchPredictions.countUnscoredOfFinishedMatches(since, before);

        Competition competition = em.persist(Competition.builder().name("Puntuada").build());
        UserAccount user = em.persist(UserAccount.builder().googleEmail(UUID.randomUUID() + "@test.invalid")
                .participantName("P").build());
        League league = em.persist(League.builder().name("Liga vigilada").joinCode("VIGILA").adminUser(user).build());
        Edition edition = em.persist(Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.MATCH_DAY).build());
        Prediction entry = em.persist(Prediction.builder().user(user).edition(edition).name("Pick").build());

        Instant yesterday = NOW.minus(1, ChronoUnit.DAYS);
        prediction(entry, match(competition, MatchStatusNormalized.FINISHED, yesterday), null);
        // Con puntos, sin terminar, recién terminado o demasiado antiguo: no cuentan.
        prediction(entry, match(competition, MatchStatusNormalized.FINISHED, yesterday), 3);
        prediction(entry, match(competition, MatchStatusNormalized.SUSPENDED, yesterday), null);
        prediction(entry, match(competition, MatchStatusNormalized.FINISHED, NOW.minus(3, ChronoUnit.HOURS)), null);
        prediction(entry, match(competition, MatchStatusNormalized.FINISHED, NOW.minus(20, ChronoUnit.DAYS)), null);
        em.flush();

        assertThat(matchPredictions.countUnscoredOfFinishedMatches(since, before)).isEqualTo(already + 1);
    }

    @Test
    void findsTheScheduledTasksThatHaveStoppedRunning() {
        lock("vigilada-parada", "3 hours");
        lock("vigilada-al-dia", "10 minutes");
        lock("otra-parada", "3 hours");

        assertThat(locks.idleFor(List.of("vigilada-parada", "vigilada-al-dia", "nunca-ha-corrido"),
                Duration.ofHours(2))).containsExactly("vigilada-parada");
        assertThat(locks.idleFor(List.of(), Duration.ofHours(2))).isEmpty();
    }

    private PushSubscription device(String name) {
        UserAccount user = em.persist(UserAccount.builder().googleEmail(name + "-" + UUID.randomUUID() + "@test.invalid")
                .participantName(name).build());
        return em.persist(PushSubscription.builder().user(user)
                .endpoint("https://web.push.apple.com/" + UUID.randomUUID()).p256dh("key").auth("auth").build());
    }

    private void delivery(PushSubscription device, String hash, boolean receiptExpected, Instant acceptedAt,
                          Instant receivedAt) {
        PushDeliveryRetry delivery = new PushDeliveryRetry();
        delivery.setSubscriptionId(device.getId());
        delivery.setUserId(device.getUser().getId());
        delivery.setPayload("{}");
        delivery.setPayloadHash(hash);
        delivery.setCreatedAt(acceptedAt);
        delivery.setExpiresAt(acceptedAt.plus(2, ChronoUnit.DAYS));
        delivery.setNextAttemptAt(acceptedAt);
        delivery.setAttempts(1);
        delivery.setReceiptToken(UUID.randomUUID());
        delivery.setReceiptExpected(receiptExpected);
        delivery.setAcceptedAt(acceptedAt);
        delivery.setReceivedAt(receivedAt);
        delivery.setFinishedAt(acceptedAt);
        em.persist(delivery);
    }

    private Match match(Competition competition, MatchStatusNormalized status, Instant kickoff) {
        return em.persist(Match.builder().competition(competition).status(status).matchDate(kickoff).build());
    }

    private void prediction(Prediction entry, Match match, Integer points) {
        em.persist(MatchPrediction.builder().prediction(entry).match(match).predictionSign("X")
                .pointsAwarded(points).build());
    }

    private void lock(String name, String ago) {
        jdbc.update("INSERT INTO shedlock (name, lock_until, locked_at, locked_by) VALUES (?,"
                + " timezone('utc', CURRENT_TIMESTAMP), timezone('utc', CURRENT_TIMESTAMP) - ?::interval, 'test')",
                name, ago);
    }
}
