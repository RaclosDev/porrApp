package app.porrapp.service.notification;

import app.porrapp.SharedPostgres;
import app.porrapp.model.Competition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchReminderSent;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MatchReminderSentRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest(properties = "spring.flyway.out-of-order=true")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers(disabledWithoutDocker = true)
class MatchReminderChannelPersistenceTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.rollback();

    private static final Instant NOW = Instant.parse("2026-12-20T19:00:00Z");

    @Autowired private TestEntityManager em;
    @Autowired private MatchReminderSentRepository reminders;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void remembersHowEachReminderWentOutAndFindsTheRecentEmails() {
        UserAccount ana = user("ana");
        UserAccount luis = user("luis");
        Competition competition = em.persist(Competition.builder().name("Recordada").build());
        Match yesterday = em.persist(Match.builder().competition(competition).matchDate(NOW).build());
        Match today = em.persist(Match.builder().competition(competition).matchDate(NOW).build());
        Match push = em.persist(Match.builder().competition(competition).matchDate(NOW).build());

        reminders.save(new MatchReminderSent(new MatchReminderSent.Key(ana.getId(), yesterday.getId()),
                NOW.minus(30, ChronoUnit.HOURS), MatchReminderSent.EMAIL));
        reminders.save(new MatchReminderSent(new MatchReminderSent.Key(ana.getId(), push.getId()),
                NOW.minus(1, ChronoUnit.HOURS)));
        reminders.save(new MatchReminderSent(new MatchReminderSent.Key(luis.getId(), today.getId()),
                NOW.minus(2, ChronoUnit.HOURS), MatchReminderSent.EMAIL));
        em.flush();
        em.clear();

        Instant since = NOW.minus(20, ChronoUnit.HOURS);
        // A Ana le salió un correo hace 30 horas y una notificación hace una: ya puede recibir otro correo.
        assertThat(reminders.existsForUserByChannelSince(ana.getId(), MatchReminderSent.EMAIL, since)).isFalse();
        assertThat(reminders.existsForUserByChannelSince(ana.getId(), MatchReminderSent.PUSH, since)).isTrue();
        assertThat(reminders.existsForUserByChannelSince(luis.getId(), MatchReminderSent.EMAIL, since)).isTrue();
        assertThat(reminders.findById(new MatchReminderSent.Key(ana.getId(), push.getId())).orElseThrow().getChannel())
                .isEqualTo(MatchReminderSent.PUSH);
    }

    @Test
    void remindersFromBeforeTheChannelExistedCountAsNotifications() {
        UserAccount ana = user("antes");
        Competition competition = em.persist(Competition.builder().name("Anterior").build());
        Match match = em.persist(Match.builder().competition(competition).matchDate(NOW).build());
        em.flush();
        jdbc.update("INSERT INTO match_reminders_sent (user_id, match_id, sent_at) VALUES (?, ?, now())",
                ana.getId(), match.getId());

        assertThat(reminders.findById(new MatchReminderSent.Key(ana.getId(), match.getId())).orElseThrow().getChannel())
                .isEqualTo(MatchReminderSent.PUSH);
    }

    private UserAccount user(String name) {
        return em.persist(UserAccount.builder().googleEmail(name + "-" + UUID.randomUUID() + "@test.invalid")
                .participantName(name).build());
    }
}
