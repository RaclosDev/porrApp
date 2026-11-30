package app.porrapp.service.account;

import app.porrapp.model.UserAccount;
import app.porrapp.repository.UserAccountRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Import;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers(disabledWithoutDocker = true)
@Import(AndroidAppVersionService.class)
class AndroidAppVersionPersistenceTest {
    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = app.porrapp.SharedPostgres.rollback();
    @Autowired private AndroidAppVersionService service;
    @Autowired private UserAccountRepository users;
    @Autowired private EntityManager entityManager;

    @Test
    void recordsTheLatestVersionOnlyOnTheAccountThatOpensTheApp() {
        var phone = users.saveAndFlush(UserAccount.builder().googleEmail("phone@test.invalid").participantName("Phone").build());
        var web = users.saveAndFlush(UserAccount.builder().googleEmail("web@test.invalid").participantName("Web").build());

        service.record(phone.getGoogleEmail(), 6);
        service.record(phone.getGoogleEmail(), 12);
        entityManager.clear();

        var updated = users.findById(phone.getId()).orElseThrow();
        assertThat(updated.getAndroidAppVersion()).isEqualTo(12);
        assertThat(updated.getAndroidAppSeenAt()).isNotNull();
        var untouched = users.findById(web.getId()).orElseThrow();
        assertThat(untouched.getAndroidAppVersion()).isNull();
        assertThat(untouched.getAndroidAppSeenAt()).isNull();
    }
}
