package app.porrapp.service.notification;

import app.porrapp.dto.PushDeviceStateRequest;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.RefreshTokenFamily;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.PushDeviceStateRepository;
import app.porrapp.repository.UserAccountRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Import;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers(disabledWithoutDocker = true)
@Import(PushDeviceStateService.class)
class PushDeviceStatePersistenceTest {
    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = app.porrapp.SharedPostgres.rollback();
    @Autowired private PushDeviceStateService service;
    @Autowired private PushDeviceStateRepository states;
    @Autowired private UserAccountRepository users;
    @Autowired private EntityManager entityManager;

    @Test
    void updatesTheSameDevicePreservesThePromptAndSeparatesAccounts() {
        var first = users.saveAndFlush(UserAccount.builder().googleEmail("first@test.invalid").participantName("First").build());
        var second = users.saveAndFlush(UserAccount.builder().googleEmail("second@test.invalid").participantName("Second").build());
        UUID device = UUID.randomUUID();
        service.observe(first.getGoogleEmail(), new PushDeviceStateRequest(device, "denied", false, true));
        var promptAt = states.findAll().getFirst().getLastPromptAt();
        assertThat(promptAt).isNotNull();
        service.observe(first.getGoogleEmail(), new PushDeviceStateRequest(device, "granted", false, false));
        service.observe(second.getGoogleEmail(), new PushDeviceStateRequest(device, "unsupported", true, false));
        entityManager.clear();
        assertThat(states.findAll()).hasSize(2).anySatisfy(state -> {
            assertThat(state.getUserId()).isEqualTo(first.getId());
            assertThat(state.getPermission()).isEqualTo("granted");
            assertThat(state.getLastPromptAt()).isEqualTo(promptAt);
            assertThat(state.getObservedAt()).isAfterOrEqualTo(promptAt);
        }).anySatisfy(state -> {
            assertThat(state.getUserId()).isEqualTo(second.getId());
            assertThat(state.isInstallRequired()).isTrue();
            assertThat(state.getLastPromptAt()).isNull();
        });
        users.deleteById(first.getId());
        users.flush();
        assertThat(states.findAll()).singleElement().satisfies(state -> assertThat(state.getUserId()).isEqualTo(second.getId()));
    }

    @Test
    void findsWhoHasTheAndroidAppAndHasNotOpenedItToday() {
        Instant today = Instant.parse("2026-12-28T23:00:00Z");
        Instant yesterday = today.minus(1, ChronoUnit.HOURS);
        Instant thisMorning = today.plus(9, ChronoUnit.HOURS);
        androidUser("abierta-hoy", 15, thisMorning, true, yesterday);
        androidUser("sin-version-abierta-hoy", null, null, true, thisMorning);
        androidUser("sin-movil", 15, yesterday, true, null);
        androidUser("sin-recordatorios", 15, yesterday, false, yesterday);
        Long opened = androidUser("abierta-ayer", 15, yesterday, true, yesterday);
        Long unknownVersion = androidUser("sin-version", null, null, true, yesterday);

        assertThat(users.findIdsWithAndroidAppUnopenedSince(today)).containsExactly(opened, unknownVersion);
    }

    /** @param phoneSeenAt última señal de su móvil con la app, o null si no tiene ninguno registrado */
    private Long androidUser(String name, Integer version, Instant seenAt, boolean reminders, Instant phoneSeenAt) {
        var user = users.saveAndFlush(UserAccount.builder().googleEmail(name + "@test.invalid").participantName(name)
                .androidAppVersion(version).androidAppSeenAt(seenAt).matchRemindersEnabled(reminders).build());
        entityManager.persist(PushSubscription.builder().user(user).endpoint("https://fcm.googleapis.com/fcm/send/" + name)
                .p256dh("key").auth("auth").build());
        if (phoneSeenAt != null) {
            entityManager.persist(PushSubscription.builder().user(user).endpoint("fcm-token:" + name)
                    .p256dh("fcm").auth("fcm").lastSeenAt(phoneSeenAt).build());
        }
        entityManager.flush();
        return user.getId();
    }

    /** Cuenta en una liga, con la sesión abierta y los avisos permitidos en un dispositivo. */
    private UserAccount allowedMember(String name, League league) {
        var user = users.saveAndFlush(UserAccount.builder().googleEmail(name + "@test.invalid").participantName(name).build());
        entityManager.persist(Membership.builder().id(new Membership.MembershipId(user.getId(), league.getId()))
                .user(user).league(league).build());
        entityManager.persist(RefreshTokenFamily.builder().user(user).createdAt(Instant.now())
                .expiresAt(Instant.now().plus(90, ChronoUnit.DAYS)).build());
        service.observe(user.getGoogleEmail(), new PushDeviceStateRequest(UUID.randomUUID(), "granted", false, false));
        return user;
    }

    @Test
    void findsWhoAllowsNotificationsButHasNoDeviceRegistered() {
        var owner = users.saveAndFlush(UserAccount.builder().googleEmail("owner@test.invalid").participantName("Owner").build());
        var league = League.builder().name("Liga de avisos").joinCode("TESTPSH1").adminUser(owner).build();
        entityManager.persist(league);

        var silent = allowedMember("silent", league);
        var registered = allowedMember("registered", league);
        entityManager.persist(PushSubscription.builder().user(registered).endpoint("https://fcm.googleapis.com/fcm/send/x")
                .p256dh("key").auth("auth").build());
        var muted = allowedMember("muted", league);
        muted.setMatchRemindersEnabled(false);
        muted.setMemberJoinedAlertsEnabled(false);
        muted.setMatchdayFinishedAlertsEnabled(false);
        muted.setPokerAlertsEnabled(false);
        muted.setBoardGameAlertsEnabled(false);
        var loggedOut = allowedMember("loggedout", league);
        entityManager.createQuery("UPDATE RefreshTokenFamily f SET f.revokedAt = :now WHERE f.user = :user")
                .setParameter("now", Instant.now()).setParameter("user", loggedOut).executeUpdate();
        var denied = users.saveAndFlush(UserAccount.builder().googleEmail("denied@test.invalid").participantName("Denied").build());
        entityManager.persist(Membership.builder().id(new Membership.MembershipId(denied.getId(), league.getId()))
                .user(denied).league(league).build());
        entityManager.persist(RefreshTokenFamily.builder().user(denied).createdAt(Instant.now())
                .expiresAt(Instant.now().plus(90, ChronoUnit.DAYS)).build());
        service.observe(denied.getGoogleEmail(), new PushDeviceStateRequest(UUID.randomUUID(), "denied", false, false));
        // Sin liga no hay avisos que esperar.
        var alone = users.saveAndFlush(UserAccount.builder().googleEmail("alone@test.invalid").participantName("Alone").build());
        entityManager.persist(RefreshTokenFamily.builder().user(alone).createdAt(Instant.now())
                .expiresAt(Instant.now().plus(90, ChronoUnit.DAYS)).build());
        service.observe(alone.getGoogleEmail(), new PushDeviceStateRequest(UUID.randomUUID(), "granted", false, false));
        entityManager.flush();

        Instant now = Instant.now();
        assertThat(states.findUserIdsAllowedWithoutDevice(now.minus(2, ChronoUnit.DAYS), now.plusSeconds(60)))
                .containsExactly(silent.getId());
        // Quien acaba de entrar todavía se está registrando: no cuenta hasta que pasa el margen.
        assertThat(states.findUserIdsAllowedWithoutDevice(now.minus(2, ChronoUnit.DAYS), now.minus(1, ChronoUnit.HOURS)))
                .isEmpty();
        // Ni quien no ha vuelto a abrir la app en los últimos días.
        assertThat(states.findUserIdsAllowedWithoutDevice(now.plus(1, ChronoUnit.HOURS), now.plus(2, ChronoUnit.HOURS)))
                .isEmpty();
    }
}
