package app.porrapp.service.account;

import app.porrapp.dto.UserDataExport;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.model.PokerMusicItem;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.PushNotificationLog;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.model.BoardGame;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.model.BoardNight;
import app.porrapp.model.BoardSidePlayer;
import app.porrapp.dto.BoardDTO;
import app.porrapp.model.ScorerPick;
import app.porrapp.model.UserAccount;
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

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers(disabledWithoutDocker = true)
@Import(UserDataExportService.class)
class UserDataExportPersistenceTest {

    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = SharedPostgres.rollback();

    @Autowired private TestEntityManager em;
    @Autowired private UserDataExportService exports;

    @Test
    void exportContainsOnlyTheUsersOwnDataAndNoPushKeys() {
        UserAccount ana = em.persist(UserAccount.builder().googleEmail("export-ana@test.invalid")
                .participantName("Ana").build());
        UserAccount other = em.persist(UserAccount.builder().googleEmail("export-other@test.invalid")
                .participantName("Otro").build());
        Competition competition = em.getEntityManager().createQuery(
                        "select c from Competition c where c.externalId = :id", Competition.class)
                .setParameter("id", Competition.WORLD_CUP_EXTERNAL_ID).getSingleResult();
        League league = em.persist(League.builder().name("Export League").joinCode("TESTEXP1")
                .adminUser(other).build());
        Edition edition = em.persist(Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build());
        for (UserAccount u : new UserAccount[]{ana, other}) {
            em.persist(Membership.builder().id(new Membership.MembershipId(u.getId(), league.getId()))
                    .user(u).league(league).build());
            em.persist(Prediction.builder().user(u).edition(edition).name(u.getParticipantName())
                    .paymentStatus("PENDING").build());
        }
        em.persist(PushSubscription.builder().user(ana).endpoint("https://push.test/ana")
                .p256dh("secret-key").auth("secret-auth").build());
        em.persist(PushNotificationLog.builder().userId(ana.getId()).title("Te faltan 2 predicciones")
                .body("Export League").url("/jornadas").build());
        em.persist(PushNotificationLog.builder().userId(other.getId()).title("Aviso de Otro")
                .body("Export League").build());
        em.flush();
        em.clear();

        UserDataExport export = exports.export("export-ana@test.invalid");

        assertThat(export.profile().email()).isEqualTo("export-ana@test.invalid");
        assertThat(export.profile().participantName()).isEqualTo("Ana");
        assertThat(export.leagues()).singleElement()
                .satisfies(l -> assertThat(l.leagueName()).isEqualTo("Export League"));
        assertThat(export.predictions()).singleElement()
                .satisfies(p -> assertThat(p.name()).isEqualTo("Ana"));
        assertThat(export.pushDevices()).hasSize(1);
        assertThat(export.pushNotifications()).singleElement()
                .satisfies(n -> assertThat(n.title()).isEqualTo("Te faltan 2 predicciones"));
        assertThat(export.toString()).doesNotContain("Otro", "secret-key", "secret-auth", "push.test");
    }

    @Test
    void exportIncludesTheUsersOwnBoardGamePlayerButNotTheOthers() {
        UserAccount ana = em.persist(UserAccount.builder().googleEmail("board-ana@test.invalid")
                .participantName("Ana").build());
        League league = em.persist(League.builder().name("Juegos de mesa").joinCode("TESTBRD1")
                .adminUser(ana).kind(League.KIND_SCOREBOARD).build());
        em.persist(Membership.builder().id(new Membership.MembershipId(ana.getId(), league.getId()))
                .user(ana).league(league).build());
        BoardGame game = em.persist(BoardGame.builder().leagueId(league.getId()).name("Catán").sheet("FINAL")
                .rules(BoardDTO.Rules.empty()).build());
        ScoreTrackerPlayer mine = em.persist(ScoreTrackerPlayer.builder().leagueId(league.getId()).name("Ana")
                .position(0).userId(ana.getId()).build());
        ScoreTrackerPlayer guest = em.persist(ScoreTrackerPlayer.builder().leagueId(league.getId()).name("Invitada")
                .position(1).build());
        BoardNight night = em.persist(BoardNight.builder().leagueId(league.getId())
                .playedOn(java.time.LocalDate.of(2026, 12, 4)).build());
        for (int points : new int[]{3, 5}) {
            BoardMatch match = em.persist(BoardMatch.builder().leagueId(league.getId()).nightId(night.getId())
                    .gameId(game.getId()).number(points).sheet("FINAL").rules(BoardDTO.Rules.empty())
                    .status(BoardMatch.FINISHED).watchToken("tok" + points).build());
            BoardMatchSide side = em.persist(BoardMatchSide.builder().matchId(match.getId()).seat(0)
                    .placement(1).leaguePoints(points).build());
            BoardMatchSide other = em.persist(BoardMatchSide.builder().matchId(match.getId()).seat(1)
                    .placement(2).leaguePoints(99).build());
            em.persist(new BoardSidePlayer(side.getId(), mine.getId(), league.getId()));
            em.persist(new BoardSidePlayer(other.getId(), guest.getId(), league.getId()));
        }
        em.flush();
        em.clear();

        UserDataExport export = exports.export("board-ana@test.invalid");

        assertThat(export.boardGames()).singleElement().satisfies(p -> {
            assertThat(p.leagueId()).isEqualTo(league.getId());
            assertThat(p.name()).isEqualTo("Ana");
            assertThat(p.matchesPlayed()).isEqualTo(2);
            assertThat(p.leaguePoints()).isEqualTo(8);
        });
        assertThat(export.toString()).doesNotContain("Invitada");
    }

    @Test
    void exportIncludesTheUsersTopScorerAndPokerSongsButNotTheOthers() {
        UserAccount ana = em.persist(UserAccount.builder().googleEmail("extra-ana@test.invalid")
                .participantName("Ana").build());
        UserAccount other = em.persist(UserAccount.builder().googleEmail("extra-other@test.invalid")
                .participantName("Otro").build());
        Competition competition = em.getEntityManager().createQuery(
                        "select c from Competition c where c.externalId = :id", Competition.class)
                .setParameter("id", Competition.WORLD_CUP_EXTERNAL_ID).getSingleResult();
        League league = em.persist(League.builder().name("Extra League").joinCode("TESTEXT1")
                .adminUser(ana).build());
        Edition edition = em.persist(Edition.builder().league(league).competition(competition)
                .poolFormat(PoolFormat.KNOCKOUTS_ONLY).build());
        for (UserAccount u : new UserAccount[]{ana, other}) {
            Prediction p = em.persist(Prediction.builder().user(u).edition(edition).name(u.getParticipantName())
                    .paymentStatus("PENDING").build());
            em.persist(ScorerPick.builder().predictionId(p.getId()).writtenName("Pichichi de " + u.getParticipantName())
                    .updatedAt(Instant.now()).build());
            PokerMusicItem song = new PokerMusicItem();
            song.setLeagueId(league.getId());
            song.setVideoId(u == ana ? "aaaaaaaaaaa" : "bbbbbbbbbbb");
            song.setTitle("Canción de " + u.getParticipantName());
            song.setChannel("Canal");
            song.setAddedBy(u.getId());
            song.setAddedByName(u.getParticipantName());
            song.setCreatedAt(1_700_000_000_000L);
            em.persist(song);
        }
        em.flush();
        em.clear();

        UserDataExport export = exports.export("extra-ana@test.invalid");

        assertThat(export.predictions()).singleElement()
                .satisfies(p -> assertThat(p.topScorer()).isEqualTo("Pichichi de Ana"));
        assertThat(export.pokerSongs()).singleElement().satisfies(s -> {
            assertThat(s.title()).isEqualTo("Canción de Ana");
            assertThat(s.requestedAt()).isEqualTo(Instant.ofEpochMilli(1_700_000_000_000L));
        });
        assertThat(export.toString()).doesNotContain("Otro", "bbbbbbbbbbb");
    }
}
