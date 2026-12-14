package app.porrapp.service.account;

import app.porrapp.dto.UserDataExport;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.Membership;
import app.porrapp.dto.PokerDTO;
import app.porrapp.model.PokerMusicItem;
import app.porrapp.model.PokerSession;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.model.PushNotificationLog;
import app.porrapp.model.PushSubscription;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.model.BoardGame;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.model.BoardNight;
import app.porrapp.model.BoardNightPlayer;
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
import java.time.LocalDate;
import java.util.List;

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
        assertThat(export.profile().pokerAlertsEnabled()).isTrue();
        assertThat(export.profile().boardGameAlertsEnabled()).isTrue();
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
            assertThat(p.matches()).hasSize(2).allSatisfy(m -> {
                assertThat(m.game()).isEqualTo("Catán");
                assertThat(m.playedOn()).isEqualTo(LocalDate.of(2026, 12, 4));
                assertThat(m.status()).isEqualTo(BoardMatch.FINISHED);
                assertThat(m.placement()).isEqualTo(1);
            });
            assertThat(p.matches()).extracting(UserDataExport.BoardGameMatch::leaguePoints).containsExactly(3, 5);
        });
        assertThat(export.leagues()).singleElement()
                .satisfies(l -> assertThat(l.kind()).isEqualTo(League.KIND_SCOREBOARD));
        assertThat(export.pokerTournaments()).isEmpty();
        assertThat(export.toString()).doesNotContain("Invitada");
    }

    @Test
    void exportIncludesTheUsersOwnAnswersToBoardNightsButNotTheOthers() {
        UserAccount ana = em.persist(UserAccount.builder().googleEmail("night-ana@test.invalid")
                .participantName("Ana").build());
        UserAccount luis = em.persist(UserAccount.builder().googleEmail("night-luis@test.invalid")
                .participantName("Luis").build());
        League league = em.persist(League.builder().name("Juegos de mesa").joinCode("TESTNGT1")
                .adminUser(luis).kind(League.KIND_SCOREBOARD).build());
        ScoreTrackerPlayer mine = em.persist(ScoreTrackerPlayer.builder().leagueId(league.getId()).name("Ana")
                .position(0).userId(ana.getId()).build());
        ScoreTrackerPlayer his = em.persist(ScoreTrackerPlayer.builder().leagueId(league.getId()).name("Luis")
                .position(1).userId(luis.getId()).build());
        BoardNight first = em.persist(BoardNight.builder().leagueId(league.getId()).scheduled(true)
                .playedOn(LocalDate.of(2026, 12, 18)).title("En casa de Luis, calle Mayor 3")
                .createdByUserId(luis.getId()).build());
        BoardNight second = em.persist(BoardNight.builder().leagueId(league.getId()).scheduled(true)
                .playedOn(LocalDate.of(2026, 12, 27)).build());
        BoardNight unanswered = em.persist(BoardNight.builder().leagueId(league.getId()).scheduled(true)
                .playedOn(LocalDate.of(2027, 1, 3)).build());
        em.persist(new BoardNightPlayer(first.getId(), mine.getId(), "YES"));
        em.persist(new BoardNightPlayer(second.getId(), mine.getId(), "MAYBE"));
        em.persist(new BoardNightPlayer(first.getId(), his.getId(), "NO"));
        em.persist(new BoardNightPlayer(unanswered.getId(), his.getId(), "YES"));
        em.flush();
        em.clear();

        UserDataExport export = exports.export("night-ana@test.invalid");

        assertThat(export.boardGames()).singleElement().satisfies(p -> {
            assertThat(p.name()).isEqualTo("Ana");
            assertThat(p.matches()).isEmpty();
            assertThat(p.nightAnswers()).containsExactly(
                    new UserDataExport.BoardNightAnswer(first.getId(), LocalDate.of(2026, 12, 18), "YES"),
                    new UserDataExport.BoardNightAnswer(second.getId(), LocalDate.of(2026, 12, 27), "MAYBE"));
        });
        assertThat(export.toString()).doesNotContain("Luis").doesNotContain("calle Mayor");

        assertThat(exports.export("night-luis@test.invalid").boardGames()).singleElement()
                .satisfies(p -> assertThat(p.nightAnswers())
                        .extracting(UserDataExport.BoardNightAnswer::answer).containsExactly("NO", "YES"));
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

    @Test
    void exportIncludesTheUsersOwnPokerResultsAndSignUpsButNotTheOthers() {
        UserAccount ana = em.persist(UserAccount.builder().googleEmail("poker-ana@test.invalid")
                .participantName("Ana").build());
        UserAccount other = em.persist(UserAccount.builder().googleEmail("poker-other@test.invalid")
                .participantName("Otro").build());
        League league = em.persist(League.builder().name("Póker de los sábados").joinCode("TESTPKR1")
                .adminUser(other).kind(League.KIND_POKER).build());
        League foreign = em.persist(League.builder().name("Liga ajena").joinCode("TESTPKR2")
                .adminUser(other).kind(League.KIND_POKER).build());
        em.persist(Membership.builder().id(new Membership.MembershipId(ana.getId(), league.getId()))
                .user(ana).league(league).build());
        ScoreTrackerPlayer mine = em.persist(ScoreTrackerPlayer.builder().leagueId(league.getId()).name("Ana")
                .position(0).userId(ana.getId()).build());
        ScoreTrackerPlayer rival = em.persist(ScoreTrackerPlayer.builder().leagueId(league.getId()).name("Rival")
                .position(1).userId(other.getId()).build());
        ScoreTrackerPlayer stranger = em.persist(ScoreTrackerPlayer.builder().leagueId(foreign.getId())
                .name("Desconocida").position(0).userId(other.getId()).build());

        PokerSession closed = pokerSession(league.getId(), LocalDate.of(2026, 11, 7), List.of(
                new PokerDTO.Entry(mine.getId(), "Ana", 1, 0), new PokerDTO.Entry(rival.getId(), "Rival", 0, 0)));
        closed.setEliminations(List.of(rival.getId()));
        closed.setStartedAt(1_700_000_000_000L);
        closed.setClosedAt(1_700_000_900_000L);
        em.persist(closed);
        PokerSession upcoming = em.persist(pokerSession(league.getId(), LocalDate.of(2026, 12, 19), List.of(
                new PokerDTO.Entry(rival.getId(), "Rival", 0, 0), new PokerDTO.Entry(mine.getId(), "Ana", 0, 0))));
        em.persist(pokerSession(league.getId(), LocalDate.of(2026, 12, 26), List.of(
                new PokerDTO.Entry(rival.getId(), "Rival", 0, 0))));
        em.persist(pokerSession(foreign.getId(), LocalDate.of(2026, 12, 5), List.of(
                new PokerDTO.Entry(stranger.getId(), "Desconocida", 0, 0))));
        em.flush();
        em.clear();

        UserDataExport export = exports.export("poker-ana@test.invalid");

        assertThat(export.leagues()).singleElement()
                .satisfies(l -> assertThat(l.kind()).isEqualTo(League.KIND_POKER));
        assertThat(export.pokerTournaments()).hasSize(2);
        assertThat(export.pokerTournaments().get(0)).satisfies(t -> {
            assertThat(t.leagueId()).isEqualTo(league.getId());
            assertThat(t.tournamentId()).isEqualTo(closed.getId());
            assertThat(t.date()).isEqualTo(LocalDate.of(2026, 11, 7));
            assertThat(t.status()).isEqualTo("CLOSED");
            assertThat(t.playerName()).isEqualTo("Ana");
            assertThat(t.rebuys()).isEqualTo(1);
            assertThat(t.place()).isEqualTo(1);
            assertThat(t.paidCents()).isEqualTo(1500);
            assertThat(t.prizeCents()).isEqualTo(1750);
            assertThat(t.points()).isNotNull();
        });
        assertThat(export.pokerTournaments().get(1)).satisfies(t -> {
            assertThat(t.tournamentId()).isEqualTo(upcoming.getId());
            assertThat(t.status()).isEqualTo("SCHEDULED");
            assertThat(t.place()).isNull();
            assertThat(t.paidCents()).isNull();
            assertThat(t.prizeCents()).isNull();
            assertThat(t.points()).isNull();
        });
        assertThat(export.toString()).doesNotContain("Rival", "Desconocida", "Liga ajena", "Otro");
    }

    private static PokerSession pokerSession(Long leagueId, LocalDate date, List<PokerDTO.Entry> entries) {
        PokerSession session = new PokerSession();
        session.setLeagueId(leagueId);
        session.setScheduledOn(date);
        session.setSettings(new PokerDTO.Settings(1000, 5000, new PokerDTO.Extra(500, 5000, null, 1), null,
                List.of(70, 30), List.of(new PokerDTO.BlindLevel(10, 25, 50, 0))));
        session.setEntries(entries);
        return session;
    }
}
