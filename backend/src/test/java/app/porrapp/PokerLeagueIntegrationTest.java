
package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.config.JwtUtil;
import app.porrapp.dto.PokerDTO.*;
import app.porrapp.model.LeaguePlan;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.LeagueMembershipService;
import app.porrapp.service.league.PokerLeagueService;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=poker-league-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class PokerLeagueIntegrationTest {
    @Container @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:18-alpine")
            .withTmpFs(java.util.Map.of("/var/lib/postgresql", "rw"))
            .withCommand("postgres", "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off");

    @MockitoBean DataInitializer dataInitializer;
    @MockitoBean SyncService syncService;
    @MockitoBean TopScorerService topScorerService;
    @Autowired UserAccountRepository users;
    @Autowired LeagueRepository leagues;
    @Autowired LeagueMembershipService memberships;
    @Autowired PokerLeagueService service;
    @Autowired app.porrapp.service.account.AccountDeletionService deletion;
    @Autowired app.porrapp.repository.ScoreTrackerPlayerRepository roster;
    @Autowired JwtUtil jwt;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @LocalServerPort int port;
    private final ObjectMapper json = new ObjectMapper();
    private final HttpClient http = HttpClient.newHttpClient();

    @Test
    void creatorDelegatesWithoutLosingControlAndRevocationTakesEffect() throws Exception {
        var creator = user("Creador");
        var admin = user("Admin");
        var second = user("Segundo");
        var organizer = user("Organizador");
        var outsider = user("Ajeno");
        var league = decode(send("POST", "/api/poker", creator,
                new CreateLeague("Liga con equipo", UUID.randomUUID())), 201);
        String group = "/api/groups/" + league.id();
        String poker = "/api/poker/" + league.id();
        for (var member : List.of(admin, second, organizer)) memberships.join(league.id(), member.getGoogleEmail());

        assertThat(send("PUT", group + "/members/" + admin.getId() + "/role", outsider,
                java.util.Map.of("role", "ADMIN")).statusCode()).isEqualTo(403);
        for (var member : List.of(admin, second)) {
            assertThat(send("PUT", group + "/members/" + member.getId() + "/role", creator,
                    java.util.Map.of("role", "ADMIN")).statusCode()).isEqualTo(200);
        }
        assertThat(send("PUT", group + "/members/" + organizer.getId() + "/role", creator,
                java.util.Map.of("role", "ORGANIZER")).statusCode()).isEqualTo(200);
        var members = json.readTree(send("GET", group + "/members", creator, null).body());
        assertThat(members.findValuesAsString("role")).contains("ADMIN", "ORGANIZER");
        assertThat(decode(send("GET", poker, creator, null), 200).owner()).isTrue();
        assertThat(decode(send("GET", poker, admin, null), 200).owner()).isTrue();
        assertThat(decode(send("GET", poker, organizer, null), 200).owner()).isTrue();
        assertThat(send("PUT", group + "/members/" + creator.getId() + "/role", creator,
                java.util.Map.of("role", "MEMBER")).statusCode()).isEqualTo(400);
        assertThat(send("PUT", group + "/members/" + second.getId() + "/role", admin,
                java.util.Map.of("role", "MEMBER")).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", group + "/members/" + creator.getId(), admin, null).statusCode()).isEqualTo(400);
        assertThat(send("DELETE", group + "/members/" + second.getId(), admin, null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", group, admin, null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", group, organizer, null).statusCode()).isEqualTo(403);

        var settings = new Settings(1000, 10000, null, null, List.of(100),
                List.of(new BlindLevel(15, 25, 50, 0)));
        assertThat(send("POST", poker + "/sessions", organizer,
                new CreateSession(LocalDate.of(2026, 11, 21), settings)).statusCode()).isEqualTo(201);
        assertThat(send("PUT", group + "/members/" + organizer.getId() + "/role", creator,
                java.util.Map.of("role", "MEMBER")).statusCode()).isEqualTo(200);
        assertThat(decode(send("GET", poker, organizer, null), 200).owner()).isFalse();
        assertThat(send("POST", poker + "/sessions", organizer,
                new CreateSession(LocalDate.of(2026, 11, 28), settings)).statusCode()).isEqualTo(403);
        assertThat(send("PUT", group + "/members/" + admin.getId() + "/role", creator,
                java.util.Map.of("role", "MEMBER")).statusCode()).isEqualTo(200);
        assertThat(decode(send("GET", poker, admin, null), 200).owner()).isFalse();
        assertThat(decode(send("GET", poker, second, null), 200).owner()).isTrue();
    }

    @Test
    void theSummaryShowsTheNextTournamentOnlyToMembers() throws Exception {
        var creator = user("Convoca");
        var outsider = user("Mira");
        var league = decode(send("POST", "/api/poker", creator,
                new CreateLeague("Timba del mes", UUID.randomUUID())), 201);
        String summary = "/api/groups/mine/summary";
        assertThat(json.readTree(send("GET", summary, creator, null).body()).get(0).has("nextPoker")).isFalse();

        var settings = new Settings(1000, 10000, null, null, List.of(100),
                List.of(new BlindLevel(15, 25, 50, 0)));
        var today = LocalDate.now(java.time.ZoneId.of("Europe/Madrid"));
        for (var day : List.of(today.minusDays(10), today.plusDays(20), today.plusDays(9))) {
            assertThat(send("POST", "/api/poker/" + league.id() + "/sessions", creator,
                    new CreateSession(day, settings)).statusCode()).isEqualTo(201);
        }
        var next = json.readTree(send("GET", summary, creator, null).body()).get(0).get("nextPoker");
        assertThat(next.get("date").asString()).isEqualTo(today.plusDays(9).toString());
        assertThat(next.get("playing").asBoolean()).isFalse();
        assertThat(send("GET", summary, outsider, null).body()).isEqualTo("[]");

        // El mismo día manda la hora, y el que ya se juega va antes que cualquier otro.
        for (var time : List.of("22:30", "20:00")) {
            jdbc.update("""
                    insert into poker_sessions(league_id, scheduled_on, settings, start_time)
                    select league_id, ?, settings, ?::time from poker_sessions where league_id = ? limit 1""",
                    today.plusDays(3), time, league.id());
        }
        next = json.readTree(send("GET", summary, creator, null).body()).get(0).get("nextPoker");
        assertThat(next.get("date").asString()).isEqualTo(today.plusDays(3).toString());
        assertThat(next.get("time").asString()).startsWith("20:00");
        jdbc.update("update poker_sessions set started_at = 1 where league_id = ? and scheduled_on = ?",
                league.id(), today.minusDays(10));
        next = json.readTree(send("GET", summary, creator, null).body()).get(0).get("nextPoker");
        assertThat(next.get("playing").asBoolean()).isTrue();
    }

    @Test
    void aPokerLeagueTakesANameAndRulesButNoEntryFee() throws Exception {
        var creator = user("Creador");
        var league = decode(send("POST", "/api/poker", creator,
                new CreateLeague("Liga sin cuota", UUID.randomUUID())), 201);
        String group = "/api/groups/" + league.id();

        var fee = send("PUT", group, creator, java.util.Map.of("entryFee", true));
        assertThat(fee.statusCode()).as(fee.body()).isEqualTo(400);
        assertThat(fee.body()).contains("Solo las porras tienen cuota");
        assertThat(send("PUT", group, creator, java.util.Map.of("entryFeeNote", "10 € por Bizum")).statusCode())
                .isEqualTo(400);

        var rules = send("PUT", group, creator,
                java.util.Map.of("name", "Liga renombrada", "rules", "Una recompra por torneo"));
        assertThat(rules.statusCode()).as(rules.body()).isEqualTo(200);
        assertThat(rules.body()).contains("Liga renombrada").contains("\"entryFee\":false");
    }

    @Test
    void anOpenLeagueLetsEveryMemberRunTournamentsButNotTheHistory() throws Exception {
        var creator = user("Creador");
        var member = user("Invitado");
        var league = decode(send("POST", "/api/poker", creator,
                new CreateLeague("Liga abierta", UUID.randomUUID())), 201);
        String poker = "/api/poker/" + league.id();
        memberships.join(league.id(), member.getGoogleEmail());
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));

        assertThat(league.everyoneOrganizes()).isFalse();
        assertThat(send("PUT", poker + "/organizing", member, new Organizing(true)).statusCode()).isEqualTo(403);
        assertThat(send("POST", poker + "/sessions", member,
                new CreateSession(LocalDate.of(2026, 12, 5), settings)).statusCode()).isEqualTo(403);

        assertThat(decode(send("PUT", poker + "/organizing", creator, new Organizing(true)), 200)
                .everyoneOrganizes()).isTrue();
        assertThat(decode(send("GET", poker, member, null), 200).owner()).isTrue();
        var scheduled = decode(send("POST", poker + "/sessions", member,
                new CreateSession(LocalDate.of(2026, 12, 5), settings,
                        new Place(" Casa de Dani ", "Calle Mayor 1, Madrid"), java.time.LocalTime.of(21, 30))), 201)
                .current();
        assertThat(scheduled.place()).isEqualTo(new Place("Casa de Dani", "Calle Mayor 1, Madrid"));
        assertThat(scheduled.time()).isEqualTo(java.time.LocalTime.of(21, 30));
        var edited = decode(send("PUT", poker + "/sessions/" + scheduled.id(), member,
                new EditSession(LocalDate.of(2026, 12, 6), settings, scheduled.revision(),
                        new Place("El bar", null))), 200);
        assertThat(edited.current().date()).isEqualTo(LocalDate.of(2026, 12, 6));
        assertThat(edited.current().place()).isEqualTo(new Place("El bar", null));
        // Editar sin hora la quita.
        assertThat(edited.current().time()).isNull();
        assertThat(send("PUT", poker + "/sessions/" + scheduled.id(), member,
                new EditSession(LocalDate.of(2026, 12, 6), settings, edited.current().revision(),
                        new Place("x".repeat(61), null))).statusCode()).isEqualTo(400);
        var cleared = decode(send("PUT", poker + "/sessions/" + scheduled.id(), member,
                new EditSession(LocalDate.of(2026, 12, 6), settings, edited.current().revision())), 200);
        assertThat(cleared.current().place()).isNull();
        assertThat(send("PUT", poker + "/organizing", member, new Organizing(false)).statusCode()).isEqualTo(403);

        decode(send("PUT", poker + "/organizing", creator, new Organizing(false)), 200);
        assertThat(decode(send("GET", poker, member, null), 200).owner()).isFalse();
        assertThat(send("POST", poker + "/sessions/" + scheduled.id() + "/commands", member,
                new Command(Action.CANCEL, edited.current().revision(), null)).statusCode()).isEqualTo(403);
    }

    @Test
    void severalScheduledTournamentsCanBeJoinedSeparately() throws Exception {
        var organizer = user("Ana");
        var member = user("Luis");
        var league = decode(send("POST", "/api/poker", organizer,
                new CreateLeague("Póker de entre semana", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        memberships.join(league.id(), member.getGoogleEmail());
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        var saturday = decode(send("POST", path + "/sessions", organizer,
                new CreateSession(LocalDate.of(2026, 11, 28), settings)), 201).current();
        var both = decode(send("POST", path + "/sessions", organizer,
                new CreateSession(LocalDate.of(2026, 11, 25), settings)), 201);
        assertThat(both.upcoming()).extracting(Session::date)
                .containsExactly(LocalDate.of(2026, 11, 25), LocalDate.of(2026, 11, 28));
        var wednesday = both.current();
        assertThat(wednesday.date()).isEqualTo(LocalDate.of(2026, 11, 25));

        decode(send("PUT", path + "/sessions/" + saturday.id() + "/attendance", organizer,
                new Attendance(null, true)), 200);
        var joined = decode(send("PUT", path + "/sessions/" + saturday.id() + "/attendance", member,
                new Attendance(null, true)), 200);
        assertThat(joined.upcoming()).extracting(session -> session.entries().size()).containsExactly(0, 2);

        // El que está en juego va primero aunque haya otro programado antes.
        var started = decode(send("POST", path + "/sessions/" + saturday.id() + "/commands", organizer,
                new Command(Action.START, joined.upcoming().get(1).revision(), null)), 200);
        assertThat(started.current().id()).isEqualTo(saturday.id());
        assertThat(started.upcoming()).extracting(Session::id).containsExactly(saturday.id(), wednesday.id());

        var cancelled = decode(send("POST", path + "/sessions/" + wednesday.id() + "/commands", organizer,
                new Command(Action.CANCEL, wednesday.revision(), null)), 200);
        assertThat(cancelled.upcoming()).extracting(Session::id).containsExactly(saturday.id());

        for (int week = 1; week < 5; week++) {
            decode(send("POST", path + "/sessions", organizer,
                    new CreateSession(LocalDate.of(2026, 11, 28).plusWeeks(week), settings)), 201);
        }
        assertThat(send("POST", path + "/sessions", organizer,
                new CreateSession(LocalDate.of(2027, 1, 30), settings)).statusCode()).isEqualTo(409);
    }

    @Test
    void onlyTheOrganizerAndTheAdministrationCanEditAStartedTable() throws Exception {
        var creator = user("Creador");
        var organizer = user("Organizador");
        var member = user("Miembro");
        var league = decode(send("POST", "/api/poker", creator,
                new CreateLeague("Liga con ediciones", UUID.randomUUID())), 201);
        memberships.join(league.id(), organizer.getGoogleEmail());
        memberships.join(league.id(), member.getGoogleEmail());
        assertThat(send("PUT", "/api/groups/" + league.id() + "/members/" + organizer.getId() + "/role", creator,
                java.util.Map.of("role", "ORGANIZER")).statusCode()).isEqualTo(200);
        String path = "/api/poker/" + league.id();
        var settings = new Settings(1000, 10000, new Extra(1000, 10000, 1, 1), new Extra(1000, 10000, 1, 1), List.of(100),
                List.of(new BlindLevel(15, 25, 50, 0), new BlindLevel(15, 50, 100, 0)));
        var current = decode(send("POST", path + "/sessions", creator,
                new CreateSession(LocalDate.of(2026, 12, 18), settings)), 201).current();
        String tournament = path + "/sessions/" + current.id();
        decode(send("PUT", tournament + "/attendance", creator, new Attendance(null, true)), 200);
        var ready = decode(send("POST", tournament + "/guests", creator, new Guest("Marta")), 201).current();
        var playing = command(tournament, creator, ready, Action.START, null);
        long marta = playing.entries().get(1).playerId();
        long creatorId = playing.entries().getFirst().playerId();

        var extras = Command.setExtras(playing.revision(), marta, 3, 2);
        assertThat(send("POST", tournament + "/commands", member, extras).statusCode()).isEqualTo(403);
        var edited = decode(send("POST", tournament + "/commands", organizer, extras), 200).current();
        assertThat(edited.entries().get(1)).extracting(Entry::rebuys, Entry::addOns).containsExactly(3, 2);
        assertThat(send("POST", tournament + "/commands", creator, extras).statusCode()).isEqualTo(409);

        var clock = decode(send("POST", tournament + "/commands", creator,
                Command.setClock(edited.revision(), 1, 60_000)), 200).current();
        assertThat(clock.clock().level()).isEqualTo(1);
        assertThat(send("POST", tournament + "/commands", member,
                Command.setClock(clock.revision(), 0, 60_000)).statusCode()).isEqualTo(403);

        assertThat(send("POST", tournament + "/commands", member,
                Command.swap(clock.revision(), marta, null, "Lauri")).statusCode()).isEqualTo(403);
        assertThat(send("POST", tournament + "/commands", creator,
                Command.swap(clock.revision(), marta, creatorId, null)).statusCode()).isEqualTo(409);
        assertThat(send("POST", tournament + "/commands", creator,
                Command.swap(clock.revision(), marta, null, "   ")).statusCode()).isEqualTo(400);
        var swapped = decode(send("POST", tournament + "/commands", creator,
                Command.swap(clock.revision(), marta, null, "Lauri")), 200).current();
        assertThat(swapped.entries().get(1)).extracting(Entry::name, Entry::rebuys).containsExactly("Lauri", 3);
        assertThat(decode(send("GET", path, creator, null), 200).players()).extracting(Player::name).contains("Lauri");
    }

    @Test
    void correctionsAreLoggedForTheLeagueAndTheLastClosedTournamentCanBeReopened() throws Exception {
        var creator = user("Creador");
        var member = user("Miembro");
        var league = decode(send("POST", "/api/poker", creator,
                new CreateLeague("Liga con registro", UUID.randomUUID())), 201);
        memberships.join(league.id(), member.getGoogleEmail());
        String path = "/api/poker/" + league.id();
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        var current = decode(send("POST", path + "/sessions", creator,
                new CreateSession(LocalDate.of(2026, 12, 18), settings)), 201).current();
        String tournament = path + "/sessions/" + current.id();
        decode(send("PUT", tournament + "/attendance", creator, new Attendance(null, true)), 200);
        decode(send("POST", tournament + "/guests", creator, new Guest("Marta")), 201);
        var ready = decode(send("POST", tournament + "/guests", creator, new Guest("Bea")), 201).current();
        var playing = command(tournament, creator, ready, Action.START, null);
        var ids = playing.entries().stream().map(Entry::playerId).toList();

        var fallen = decode(send("POST", tournament + "/commands", creator,
                Command.setEliminations(playing.revision(), List.of(ids.get(2), ids.get(1)))), 200).current();
        assertThat(fallen.eliminations()).containsExactly(ids.get(2), ids.get(1));
        assertThat(send("POST", tournament + "/commands", member,
                Command.setEliminations(fallen.revision(), List.of())).statusCode()).isEqualTo(403);
        var seenByMember = decode(send("GET", path, member, null), 200).current();
        assertThat(seenByMember.edits()).hasSize(1);
        assertThat(seenByMember.edits().getFirst().by()).isEqualTo("Creador");
        assertThat(seenByMember.edits().getFirst().text()).contains("Bea", "Marta");

        var closed = command(tournament, creator, fallen, Action.CLOSE, null);
        assertThat(closed).isNull();
        var history = history(send("GET", path + "/history", creator, null));
        assertThat(history).hasSize(1);
        String reopen = path + "/history/" + history.getFirst().id() + "/reopen";
        assertThat(send("POST", reopen, member, new Reopen(history.getFirst().revision())).statusCode()).isEqualTo(403);
        assertThat(send("POST", reopen, creator, new Reopen(history.getFirst().revision() + 5)).statusCode())
                .isEqualTo(409);
        var reopened = decode(send("POST", reopen, creator, new Reopen(history.getFirst().revision())), 200).current();
        assertThat(reopened.closedAt()).isNull();
        assertThat(reopened.edits()).extracting(Edit::text).contains("reabrió el torneo");
        assertThat(history(send("GET", path + "/history", creator, null))).isEmpty();
    }

    @Test
    void latecomersCanJoinAStartedTableButNobodyLeavesIt() throws Exception {
        var organizer = user("Ana");
        var member = user("Luis");
        var league = decode(send("POST", "/api/poker", organizer,
                new CreateLeague("Póker de los viernes", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        memberships.join(league.id(), member.getGoogleEmail());
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        var current = decode(send("POST", path + "/sessions", organizer,
                new CreateSession(LocalDate.of(2026, 11, 20), settings)), 201).current();
        String tournament = path + "/sessions/" + current.id();
        decode(send("PUT", tournament + "/attendance", organizer, new Attendance(null, true)), 200);
        var ready = decode(send("POST", tournament + "/guests", organizer, new Guest("Marta")), 201).current();
        var playing = command(tournament, organizer, ready, Action.START, null);
        assertThat(playing.potCents()).isEqualTo(2000);

        var late = decode(send("PUT", tournament + "/attendance", member, new Attendance(null, true)), 200).current();
        assertThat(late.entries()).hasSize(3);
        assertThat(late.potCents()).isEqualTo(3000);
        var withGuest = decode(send("POST", tournament + "/guests", organizer, new Guest("Paz")), 201).current();
        assertThat(withGuest.entries()).hasSize(4);
        assertThat(send("POST", tournament + "/guests", member, new Guest("Bea")).statusCode()).isEqualTo(403);
        assertThat(send("PUT", tournament + "/attendance", member, new Attendance(null, false))
                .statusCode()).isEqualTo(409);
    }

    @Test
    void theFreePlanSeatsTenPlayersPerTournamentAndTheLigaPlanTwenty() throws Exception {
        var organizer = user("Ana");
        var league = decode(send("POST", "/api/poker", organizer,
                new CreateLeague("Póker gratis", UUID.randomUUID())), 201);
        assertThat(league.plan()).isEqualTo("FREE");
        assertThat(league.maxEntries()).isEqualTo(10);
        assertThat(league.music()).isFalse();
        String path = "/api/poker/" + league.id();
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        var current = decode(send("POST", path + "/sessions", organizer,
                new CreateSession(LocalDate.of(2026, 12, 5), settings)), 201).current();
        String tournament = path + "/sessions/" + current.id();
        for (int seat = 1; seat <= 10; seat++) {
            decode(send("POST", tournament + "/guests", organizer, new Guest("Jugador " + seat)), 201);
        }
        var full = send("POST", tournament + "/guests", organizer, new Guest("Jugador 11"));
        assertThat(full.statusCode()).isEqualTo(409);
        assertThat(full.body()).contains("El plan Gratis admite hasta 10 jugadores por torneo");

        var saved = leagues.findById(league.id()).orElseThrow();
        saved.setPlan(LeaguePlan.LIGA);
        leagues.save(saved);
        var upgraded = decode(send("POST", tournament + "/guests", organizer, new Guest("Jugador 11")), 201);
        assertThat(upgraded.maxEntries()).isEqualTo(20);
        assertThat(upgraded.current().entries()).hasSize(11);
    }

    @Test
    void theAdministrationRemovesGuestsThatAreNotSignedUpForAnOpenTournament() throws Exception {
        var organizer = user("Ana");
        var member = user("Luis");
        var league = decode(send("POST", "/api/poker", organizer,
                new CreateLeague("Póker de los martes", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        memberships.join(league.id(), member.getGoogleEmail());
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        var current = decode(send("POST", path + "/sessions", organizer,
                new CreateSession(LocalDate.of(2026, 12, 1), settings)), 201).current();
        String tournament = path + "/sessions/" + current.id();
        var withGuest = decode(send("POST", tournament + "/guests", organizer, new Guest("Marta")), 201);
        long guestId = withGuest.players().stream().filter(Player::guest).findFirst().orElseThrow().id();
        long memberId = withGuest.players().stream().filter(player -> member.getId().equals(player.userId()))
                .findFirst().orElseThrow().id();

        assertThat(send("DELETE", path + "/players/" + guestId, member, null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", path + "/players/" + guestId, organizer, null).statusCode()).isEqualTo(409);
        assertThat(send("DELETE", path + "/players/" + memberId, organizer, null).statusCode()).isEqualTo(409);

        command(tournament, organizer, withGuest.current(), Action.CANCEL, null);
        var after = decode(send("DELETE", path + "/players/" + guestId, organizer, null), 200);
        assertThat(after.players()).extracting(Player::id).doesNotContain(guestId).contains(memberId);
        assertThat(send("DELETE", path + "/players/" + guestId, organizer, null).statusCode()).isEqualTo(404);
    }

    @Test
    void membersAndGuestsCanPlayAgainWithOneHistoryAndCorrectPayouts() throws Exception {
        var organizer = user("Ana");
        var member = user("Luis");
        var outsider = user("Bea");
        var creation = new CreateLeague("Póker de los sábados", UUID.randomUUID());
        var league = decode(send("POST", "/api/poker", organizer, creation), 201);
        assertThat(service.create(organizer.getGoogleEmail(), creation).id()).isEqualTo(league.id());
        String path = "/api/poker/" + league.id();
        assertThat(send("GET", path, outsider, null).statusCode()).isEqualTo(404);
        assertThat(send("GET", path, null, null).statusCode()).isEqualTo(401);

        memberships.join(league.id(), member.getGoogleEmail());
        var memberView = decode(send("GET", path, member, null), 200);
        long memberId = memberView.myPlayerId();
        assertThat(memberView.players()).hasSize(2);
        assertThat(memberView.players()).extracting(Player::userId)
                .containsExactlyInAnyOrder(organizer.getId(), member.getId());
        assertThat(memberView.players()).extracting(Player::avatarUrl).containsOnlyNulls();

        var levels = List.of(new BlindLevel(15, 25, 50, 0), new BlindLevel(10, 0, 0, 0),
                new BlindLevel(15, 50, 100, 10));
        var settings = new Settings(1001, 10000, new Extra(500, 10000, 1, 1),
                new Extra(250, 5000, 1, 2), List.of(65, 35), levels);
        var saturday = LocalDate.of(2026, 11, 14);
        var schedule = new CreateSession(saturday, settings);
        assertThat(send("POST", path + "/sessions", member, schedule).statusCode()).isEqualTo(403);
        var current = decode(send("POST", path + "/sessions", organizer, schedule), 201).current();
        String tournament = path + "/sessions/" + current.id();
        assertThat(send("PUT", tournament + "/attendance", member, new Attendance(league.myPlayerId(), true))
                .statusCode()).isEqualTo(403);
        decode(send("PUT", tournament + "/attendance", member, new Attendance(null, true)), 200);
        decode(send("PUT", tournament + "/attendance", organizer, new Attendance(null, true)), 200);
        var withGuest = decode(send("POST", tournament + "/guests", organizer, new Guest(" Marta ")), 201);
        assertThat(withGuest.current().entries()).hasSize(3);
        long guestId = withGuest.players().stream().filter(Player::guest).findFirst().orElseThrow().id();
        assertThat(withGuest.current().entries()).anyMatch(entry -> entry.playerId() == guestId && entry.name().equals("Marta"));
        assertThat(send("POST", tournament + "/guests", organizer, new Guest("marta")).statusCode()).isEqualTo(409);

        var playing = command(tournament, organizer, withGuest.current(), Action.START, null);
        assertThat(playing.clock().level()).isZero();
        assertThat(send("PUT", tournament + "/attendance", member, new Attendance(null, false))
                .statusCode()).isEqualTo(409);
        assertThat(send("POST", tournament + "/commands", member, new Command(Action.PAUSE, playing.revision(), null))
                .statusCode()).isEqualTo(403);
        assertThat(send("POST", tournament + "/commands", organizer, new Command(Action.CLOSE, playing.revision(), null))
                .statusCode()).isEqualTo(409);
        var paused = command(tournament, organizer, playing, Action.PAUSE, null);
        assertThat(paused.clock().endsAt()).isNull();
        assertThat(send("POST", tournament + "/commands", organizer, new Command(Action.NEXT_LEVEL, playing.revision(), null))
                .statusCode()).isEqualTo(409);
        // Cualquier jugador apunta recompras, add-ons y eliminaciones; el reloj sigue siendo del organizador.
        var rebought = command(tournament, member, paused, Action.REBUY, memberId);
        assertThat(rebought.potCents()).isEqualTo(3503);
        var corrected = command(tournament, member, rebought, Action.UNDO_REBUY, memberId);
        assertThat(corrected.potCents()).isEqualTo(3003);
        rebought = command(tournament, organizer, corrected, Action.REBUY, memberId);
        var breakLevel = command(tournament, organizer, rebought, Action.NEXT_LEVEL, null);
        assertThat(breakLevel.clock().level()).isEqualTo(1);
        assertThat(breakLevel.clock().endsAt()).isNull();
        // El descanso que sigue al corte de recompras aún deja recomprar.
        var boughtOnBreak = command(tournament, organizer, breakLevel, Action.REBUY, guestId);
        breakLevel = command(tournament, organizer, boughtOnBreak, Action.UNDO_REBUY, guestId);
        var withAddOn = command(tournament, organizer, breakLevel, Action.ADD_ON, guestId);
        var eliminated = command(tournament, member, withAddOn, Action.ELIMINATE, memberId);
        var restored = command(tournament, organizer, eliminated, Action.UNDO_ELIMINATION, null);
        assertThat(restored.eliminations()).isEmpty();
        eliminated = command(tournament, organizer, restored, Action.ELIMINATE, guestId);
        eliminated = command(tournament, organizer, eliminated, Action.ELIMINATE, memberId);
        var closed = decode(send("POST", tournament + "/commands", organizer,
                new Command(Action.CLOSE, eliminated.revision(), null)), 200);
        assertThat(closed.current()).isNull();

        var history = service.history(member.getGoogleEmail(), league.id());
        assertThat(history).hasSize(1);
        var finished = history.getFirst();
        assertThat(finished.potCents()).isEqualTo(3753);
        assertThat(finished.prizes()).containsExactly(2440L, 1313L);
        assertThat(finished.results()).extracting(Result::playerId).containsExactly(league.myPlayerId(), memberId, guestId);
        assertThat(finished.results()).extracting(Result::paidCents).containsExactly(1001L, 1501L, 1251L);
        assertThat(finished.results()).extracting(Result::prizeCents).containsExactly(2440L, 1313L, 0L);
        assertThat(send("GET", path + "/history", outsider, null).statusCode()).isEqualTo(404);

        var next = decode(send("POST", path + "/sessions", organizer,
                new CreateSession(saturday.plusWeeks(1), settings)), 201);
        assertThat(next.current().entries()).isEmpty();
        assertThat(next.players()).extracting(Player::id).contains(memberId, guestId);
        decode(send("PUT", path + "/sessions/" + next.current().id() + "/attendance", member,
                new Attendance(null, true)), 200);
        assertThat(service.history(member.getGoogleEmail(), league.id())).containsExactly(finished);

        // Solo la administración corrige o borra el histórico; un torneo abierto no se toca desde ahí.
        String closedPath = path + "/history/" + finished.id();
        var edit = new EditResults(saturday.minusDays(1), finished.revision(), List.of(
                new ResultEdit(memberId, 0, 0), new ResultEdit(guestId, 0, 1),
                new ResultEdit(league.myPlayerId(), 0, 0)));
        assertThat(send("PUT", closedPath, member, edit).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", closedPath, member, null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", path + "/history/" + next.current().id(), organizer, null).statusCode())
                .isEqualTo(409);
        assertThat(send("PUT", closedPath, organizer, new EditResults(saturday, finished.revision(),
                List.of(new ResultEdit(memberId, 0, 0)))).statusCode()).isEqualTo(400);
        var edited = history(send("PUT", closedPath, organizer, edit)).getFirst();
        assertThat(edited.date()).isEqualTo(saturday.minusDays(1));
        assertThat(edited.potCents()).isEqualTo(3253);
        assertThat(edited.results()).extracting(Result::playerId).containsExactly(memberId, guestId, league.myPlayerId());
        assertThat(edited.results()).extracting(Result::prizeCents).containsExactly(2115L, 1138L, 0L);
        assertThat(send("PUT", closedPath, organizer, edit).statusCode()).isEqualTo(409);
        assertThat(history(send("DELETE", closedPath, organizer, null))).isEmpty();
    }

    @Test
    void twoPeopleMarkingAtOnceBothCountUnlessItIsTheSamePlayer() throws Exception {
        var organizer = user("Ana");
        var member = user("Luis");
        var league = decode(send("POST", "/api/poker", organizer, new CreateLeague("Marcas a la vez", UUID.randomUUID())), 201);
        memberships.join(league.id(), member.getGoogleEmail());
        String path = "/api/poker/" + league.id();
        var settings = new Settings(1000, 10000, new Extra(500, 10000, null, 1), new Extra(500, 10000, 1, 1),
                List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        String tournament = path + "/sessions/" + decode(send("POST", path + "/sessions", organizer,
                new CreateSession(LocalDate.of(2026, 12, 5), settings)), 201).current().id();
        decode(send("PUT", tournament + "/attendance", organizer, new Attendance(null, true)), 200);
        decode(send("PUT", tournament + "/attendance", member, new Attendance(null, true)), 200);
        for (String guest : List.of("Marta", "Hugo", "Inés")) {
            decode(send("POST", tournament + "/guests", organizer, new Guest(guest)), 201);
        }
        var start = command(tournament, organizer, decode(send("GET", path, organizer, null), 200).current(),
                Action.START, null);
        long revision = start.revision();
        long marta = start.entries().get(2).playerId();
        long hugo = start.entries().get(3).playerId();
        long ines = start.entries().get(4).playerId();
        var clean = new Seen(0, 0, false);

        // Otro jugador: las dos marcas salen de la misma revisión y las dos cuentan.
        assertThat(atOnce(tournament, organizer, Command.mark(Action.REBUY, revision, marta, clean),
                member, Command.mark(Action.ADD_ON, revision, hugo, clean))).containsExactly(200, 200);
        // El mismo jugador y lo mismo: cuenta una sola vez.
        assertThat(atOnce(tournament, organizer, Command.mark(Action.REBUY, revision, ines, clean),
                member, Command.mark(Action.REBUY, revision, ines, clean))).containsExactlyInAnyOrder(200, 409);
        var bought = decode(send("GET", path, member, null), 200).current();
        assertThat(bought.entries()).filteredOn(entry -> entry.playerId() == marta).extracting(Entry::rebuys).containsExactly(1);
        assertThat(bought.entries()).filteredOn(entry -> entry.playerId() == hugo).extracting(Entry::addOns).containsExactly(1);
        assertThat(bought.entries()).filteredOn(entry -> entry.playerId() == ines).extracting(Entry::rebuys).containsExactly(1);
        assertThat(bought.potCents()).isEqualTo(6500);

        // Dos eliminaciones a la vez: caen los dos; repetir una no lo elimina dos veces.
        assertThat(atOnce(tournament, organizer, Command.mark(Action.ELIMINATE, revision, marta, new Seen(1, 0, false)),
                member, Command.mark(Action.ELIMINATE, revision, hugo, new Seen(0, 1, false)))).containsExactly(200, 200);
        var repeated = send("POST", tournament + "/commands", member,
                Command.mark(Action.ELIMINATE, revision, marta, new Seen(1, 0, false)));
        assertThat(repeated.statusCode()).isEqualTo(409);
        assertThat(repeated.body()).contains("Alguien acaba de cambiar a Marta");
        // Recomprar a quien se veía en la mesa no lo devuelve a ella si acaba de caer.
        assertThat(send("POST", tournament + "/commands", organizer,
                Command.mark(Action.REBUY, revision, hugo, new Seen(0, 1, false))).statusCode()).isEqualTo(409);
        var fallen = decode(send("GET", path, member, null), 200).current();
        assertThat(fallen.eliminations()).containsExactlyInAnyOrder(marta, hugo);
        assertThat(send("POST", tournament + "/commands", member,
                Command.mark(Action.UNDO_ELIMINATION, revision, marta, new Seen(1, 0, true))).statusCode()).isEqualTo(200);

        // Una web antigua no dice lo que veía: sigue mandando la revisión.
        assertThat(send("POST", tournament + "/commands", member, new Command(Action.REBUY, revision, ines)).statusCode())
                .isEqualTo(409);
        // Y lo que no es de un jugador sigue pidiendo la mesa al día aunque lo mande.
        assertThat(send("POST", tournament + "/commands", organizer,
                Command.mark(Action.NEXT_LEVEL, revision, ines, new Seen(1, 0, false))).statusCode()).isEqualTo(409);
    }

    /** Manda las dos órdenes a la vez y devuelve los códigos de respuesta, en su orden. */
    private List<Integer> atOnce(String tournament, UserAccount first, Command one, UserAccount second, Command two)
            throws Exception {
        var other = new java.util.concurrent.FutureTask<>(() -> send("POST", tournament + "/commands", second, two).statusCode());
        Thread.ofVirtual().start(other);
        int mine = send("POST", tournament + "/commands", first, one).statusCode();
        return List.of(mine, other.get());
    }

    private List<Session> history(HttpResponse<String> response) throws Exception {
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        return List.of(json.readValue(response.body(), Session[].class));
    }

    private Session command(String tournament, UserAccount owner, Session current, Action action, Long player) throws Exception {
        return decode(send("POST", tournament + "/commands", owner, new Command(action, current.revision(), player)), 200)
                .current();
    }

    @Test
    void everyWriteTellsTheMembersDevicesAtOnceAndNobodyElse() throws Exception {
        var creator = user("Creador");
        var member = user("Miembro");
        var outsider = user("Ajeno");
        var league = decode(send("POST", "/api/poker", creator,
                new CreateLeague("Liga en directo", UUID.randomUUID())), 201);
        memberships.join(league.id(), member.getGoogleEmail());
        String poker = "/api/poker/" + league.id();
        var memberDevice = new Device(member);
        var outsiderDevice = new Device(outsider);
        var anonymousDevice = new Device(null);
        String notice = "{leagueId=" + league.id() + ", type=POKER_UPDATED}";
        var settings = new Settings(1000, 10000, null, null, List.of(100),
                List.of(new BlindLevel(15, 25, 50, 0)));

        // Programar, apuntarse, empezar, recomprar, eliminar y cambiar quién organiza: cada escritura avisa.
        var scheduled = decode(send("POST", poker + "/sessions", creator,
                new CreateSession(LocalDate.of(2026, 12, 19), settings)), 201);
        assertThat(memberDevice.next()).isEqualTo(notice);
        String session = poker + "/sessions/" + scheduled.current().id();
        decode(send("PUT", session + "/attendance", creator, new Attendance(null, true)), 200);
        assertThat(memberDevice.next()).isEqualTo(notice);
        var joined = decode(send("PUT", session + "/attendance", member, new Attendance(null, true)), 200);
        assertThat(memberDevice.next()).isEqualTo(notice);
        var started = decode(send("POST", session + "/commands", creator,
                new Command(Action.START, joined.current().revision(), null)), 200);
        assertThat(memberDevice.next()).isEqualTo(notice);
        var paused = decode(send("POST", session + "/commands", creator,
                new Command(Action.PAUSE, started.current().revision(), null)), 200);
        assertThat(memberDevice.next()).isEqualTo(notice);
        decode(send("POST", session + "/commands", member,
                new Command(Action.ELIMINATE, paused.current().revision(), playerOf(paused, member))), 200);
        assertThat(memberDevice.next()).isEqualTo(notice);
        // Con uno solo en pie ya hay ganador: nadie se apunta solo. Y lo que marca quien no juega queda escrito.
        var watcher = user("Mirón");
        assertThat(send("POST", "/api/groups/join", watcher, java.util.Map.of("joinCode", league.joinCode()))
                .statusCode()).isEqualTo(200);
        assertThat(send("PUT", session + "/attendance", watcher, new Attendance(null, true)).statusCode()).isEqualTo(409);
        var now = decode(send("GET", poker, watcher, null), 200);
        assertThat(now.current().edits()).isEmpty();
        var undone = decode(send("POST", session + "/commands", watcher,
                new Command(Action.UNDO_ELIMINATION, now.current().revision(), playerOf(now, member))), 200);
        assertThat(undone.current().edits()).extracting(Edit::text)
                .singleElement().asString().startsWith("quitó la eliminación de");
        assertThat(memberDevice.next()).isEqualTo(notice);
        decode(send("PUT", poker + "/organizing", creator, new Organizing(true)), 200);
        assertThat(memberDevice.next()).isEqualTo(notice);

        // Una escritura rechazada no avisa, y quien no es de la liga (o no se ha identificado) no recibe nada.
        assertThat(send("PUT", poker + "/organizing", outsider, new Organizing(false)).statusCode()).isEqualTo(404);
        assertThat(memberDevice.quiet()).isTrue();
        assertThat(outsiderDevice.quiet()).isTrue();
        assertThat(anonymousDevice.quiet()).isTrue();
    }

    @Test
    void whoJoinsTakesTheHistoryOfTheGuestTheyWere() throws Exception {
        var creator = user("Creador");
        var dani = user("Dani");
        var fresh = user("Nueva");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Con invitados", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        long guest = playAndClose(path, creator, "Dani");
        var before = history(send("GET", path + "/history", creator, null)).getFirst();
        // Otros dos torneos sin empezar: en uno está apuntado el invitado; en el otro, solo se apuntará la cuenta.
        String both = newTournament(path, creator);
        decode(send("PUT", both + "/attendance", creator, new Attendance(guest, true)), 200);
        String mineOnly = newTournament(path, creator);
        assertThat(decode(send("GET", path, creator, null), 200).canSayWho()).isFalse();

        for (var one : List.of(dani, fresh)) {
            memberships.join(league.id(), one.getGoogleEmail());
            assertThat(decode(send("GET", path, one, null), 200).canSayWho()).isTrue();
        }
        decode(send("PUT", both + "/attendance", dani, new Attendance(null, true)), 200);
        decode(send("PUT", mineOnly + "/attendance", dani, new Attendance(null, true)), 200);

        var claimed = decode(send("PUT", path + "/me", dani, new Claim(guest)), 200);
        assertThat(claimed.myPlayerId()).isEqualTo(guest);
        assertThat(claimed.canSayWho()).isFalse();
        // El que se creó al entrar era «Dani (2)»: sobra, y el invitado se llama ya como su cuenta.
        assertThat(claimed.players()).extracting(Player::name).containsExactlyInAnyOrder("Creador", "Dani", "Nueva");
        assertThat(claimed.upcoming()).allSatisfy(session -> assertThat(session.entries())
                .singleElement().extracting(Entry::playerId).isEqualTo(guest));
        // El torneo cerrado sigue igual: mismos puestos, premios y puntos, y ya es de su cuenta.
        assertThat(history(send("GET", path + "/history", dani, null)).getFirst().results()).isEqualTo(before.results());
        // Repetir el mismo toque no cambia nada, y ya no se puede ser otro.
        assertThat(decode(send("PUT", path + "/me", dani, new Claim(guest)), 200).players()).hasSize(3);
        var spare = decode(send("POST", both + "/guests", creator, new Guest("Otro")), 201).players().stream()
                .filter(player -> player.name().equals("Otro")).findFirst().orElseThrow();
        assertThat(send("PUT", path + "/me", dani, new Claim(spare.id())).statusCode()).isEqualTo(409);

        // «Soy nuevo» es elegir el propio; ni el de otra cuenta ni el de otra liga se pueden elegir.
        assertThat(send("PUT", path + "/me", fresh, new Claim(guest)).statusCode()).isEqualTo(409);
        var other = decode(send("POST", "/api/poker", creator, new CreateLeague("Otra", UUID.randomUUID())), 201);
        long stranger = playAndClose("/api/poker/" + other.id(), creator, "Ajeno");
        assertThat(send("PUT", path + "/me", fresh, new Claim(stranger)).statusCode()).isEqualTo(404);
        assertThat(send("PUT", "/api/poker/" + other.id() + "/me", fresh, new Claim(stranger)).statusCode()).isEqualTo(404);
        assertThat(send("PUT", path + "/me", null, new Claim(guest)).statusCode()).isIn(401, 403);
        long mine = decode(send("GET", path, fresh, null), 200).myPlayerId();
        var stays = decode(send("PUT", path + "/me", fresh, new Claim(mine)), 200);
        assertThat(stays.canSayWho()).isFalse();
        assertThat(stays.myPlayerId()).isEqualTo(mine);
        assertThat(send("PUT", path + "/me", fresh, new Claim(spare.id())).statusCode()).isEqualTo(409);
    }

    @Test
    void nobodyIsTheGuestTheyHavePlayedWith() throws Exception {
        var creator = user("Creador");
        var member = user("Marta");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Rivales", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        memberships.join(league.id(), member.getGoogleEmail());
        String tournament = newTournament(path, creator);
        decode(send("PUT", tournament + "/attendance", member, new Attendance(null, true)), 200);
        var ready = decode(send("POST", tournament + "/guests", creator, new Guest("Bea")), 201);
        long guest = ready.players().stream().filter(Player::guest).findFirst().orElseThrow().id();
        assertThat(decode(send("GET", path, member, null), 200).canSayWho()).isTrue();
        command(tournament, creator, ready.current(), Action.START, null);

        // Ya ha jugado con su cuenta: no se le pregunta, y con quien comparte mesa no puede ser.
        var playing = decode(send("GET", path, member, null), 200);
        assertThat(playing.canSayWho()).isFalse();
        assertThat(send("PUT", path + "/me", member, new Claim(guest)).statusCode()).isEqualTo(409);
        var after = decode(send("GET", path, member, null), 200);
        assertThat(after.myPlayerId()).isEqualTo(playing.myPlayerId());
        assertThat(after.current().entries()).isEqualTo(playing.current().entries());
        assertThat(after.players()).hasSize(3);
    }

    @Test
    void aWrongChoiceIsUndoneByTheAdministrationAndTheGuestKeepsTheirHistory() throws Exception {
        var creator = user("Creador");
        var luis = user("Luis");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Equivocado", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        long dani = playAndClose(path, creator, "Dani");
        long real = playAndClose(path, creator, "Luisito");
        var before = history(send("GET", path + "/history", creator, null)).stream().map(Session::results).toList();
        String open = newTournament(path, creator);
        decode(send("PUT", open + "/attendance", creator, new Attendance(dani, true)), 200);
        memberships.join(league.id(), luis.getGoogleEmail());
        // Aún no ha elegido: no hay nada que separar.
        var waiting = decode(send("GET", path, luis, null), 200);
        assertThat(waiting.players()).noneMatch(Player::separable);
        assertThat(decode(send("DELETE", path + "/players/" + waiting.myPlayerId() + "/account", creator, null), 200)
                .players()).isEqualTo(waiting.players());

        assertThat(decode(send("PUT", path + "/me", luis, new Claim(dani)), 200).players()).filteredOn(Player::separable)
                .extracting(Player::id).containsExactly(dani);
        String separate = path + "/players/" + dani + "/account";
        assertThat(send("DELETE", separate, luis, null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", separate, null, null).statusCode()).isIn(401, 403);
        long owner = playerOf(decode(send("GET", path, creator, null), 200), creator);
        assertThat(send("DELETE", path + "/players/" + owner + "/account", creator, null).statusCode()).isEqualTo(409);

        // Dos veces seguidas es lo mismo que una.
        for (int i = 0; i < 2; i++) {
            var view = decode(send("DELETE", separate, creator, null), 200);
            assertThat(view.players()).extracting(Player::name)
                    .containsExactlyInAnyOrder("Creador", "Dani", "Luisito", "Luis");
            assertThat(view.current().entries()).singleElement().extracting(Entry::name).isEqualTo("Dani");
        }
        assertThat(history(send("GET", path + "/history", creator, null)).stream().map(Session::results).toList())
                .isEqualTo(before);

        // Se le vuelve a preguntar y ahora acierta. Tras expulsarlo, el jugador también se puede separar.
        assertThat(decode(send("GET", path, luis, null), 200).canSayWho()).isTrue();
        assertThat(decode(send("PUT", path + "/me", luis, new Claim(real)), 200).myPlayerId()).isEqualTo(real);
        memberships.kick(league.id(), luis.getId(), creator.getGoogleEmail());
        var after = decode(send("DELETE", path + "/players/" + real + "/account", creator, null), 200);
        assertThat(after.players()).hasSize(3).filteredOn(Player::guest).extracting(Player::name)
                .containsExactlyInAnyOrder("Dani", "Luisito");
        assertThat(after.players()).noneMatch(Player::separable);
    }

    @Test
    void separatingGivesEachOneTheirOwnTournamentsEvenIfTheAccountHadPlayed() throws Exception {
        var creator = user("Creador");
        var luis = user("Luis");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Los dos jugaron", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        long dani = playAndClose(path, creator, "Dani");
        memberships.join(league.id(), luis.getGoogleEmail());
        // Luis juega con su cuenta contra Bea antes de contestar.
        String mine = newTournament(path, creator);
        decode(send("PUT", mine + "/attendance", luis, new Attendance(null, true)), 200);
        var ready = decode(send("POST", mine + "/guests", creator, new Guest("Bea")), 201);
        long bea = ready.players().stream().filter(player -> player.name().equals("Bea")).findFirst().orElseThrow().id();
        long luisBefore = ready.current().entries().getFirst().playerId();
        winner(mine, creator, ready.current(), luisBefore);
        // Tres sin empezar: uno de Dani, otro de los dos y otro solo de Luis.
        String his = newTournament(path, creator);
        String both = newTournament(path, creator);
        String own = newTournament(path, creator);
        for (String open : List.of(his, both)) decode(send("PUT", open + "/attendance", creator, new Attendance(dani, true)), 200);
        for (String open : List.of(both, own)) decode(send("PUT", open + "/attendance", luis, new Attendance(null, true)), 200);
        var before = names(path, creator);
        var money = history(send("GET", path + "/history", creator, null)).stream().map(PokerLeagueIntegrationTest::money).toList();

        decode(send("PUT", path + "/me", luis, new Claim(dani)), 200);
        var split = decode(send("DELETE", path + "/players/" + dani + "/account", creator, null), 200);
        assertThat(names(path, creator)).isEqualTo(before);
        assertThat(history(send("GET", path + "/history", creator, null)).stream().map(PokerLeagueIntegrationTest::money))
                .isEqualTo(money);
        assertThat(split.players()).extracting(Player::name).containsExactlyInAnyOrder("Creador", "Dani", "Bea", "Luis");
        assertThat(split.players()).filteredOn(player -> player.id() == dani).allMatch(Player::guest);
        // Vuelve a tener sus mesas: sigue sin poder ser Bea.
        assertThat(decode(send("GET", path, luis, null), 200).canSayWho()).isTrue();
        assertThat(send("PUT", path + "/me", luis, new Claim(bea)).statusCode()).isEqualTo(409);

        // Se equivoca otra vez y juega dos más: el que era solo suyo y el que tenían los dos se van con la cuenta.
        decode(send("PUT", path + "/me", luis, new Claim(dani)), 200);
        for (String open : List.of(own, both)) {
            var table = decode(send("PUT", open + "/attendance", creator, new Attendance(null, true)), 200).upcoming().stream()
                    .filter(session -> open.endsWith("/" + session.id())).findFirst().orElseThrow();
            winner(open, creator, table, dani);
        }
        decode(send("DELETE", path + "/players/" + dani + "/account", creator, null), 200);
        var closed = history(send("GET", path + "/history", creator, null));
        assertThat(closed).hasSize(4);
        assertThat(closed).filteredOn(session -> session.results().stream().anyMatch(row -> row.playerId() == dani)).hasSize(1);
        assertThat(closed).filteredOn(session -> session.results().getFirst().name().equals("Luis")).hasSize(3);
    }

    @Test
    void aGuestWithoutClosedTournamentsGetsTheirNameBackAndANewcomerIsJustAskedAgain() throws Exception {
        var creator = user("Creador");
        var luis = user("Luis");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Sin cerrar", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        String open = newTournament(path, creator);
        long dani = decode(send("POST", open + "/guests", creator, new Guest("Dani")), 201).current().entries().getFirst().playerId();
        memberships.join(league.id(), luis.getGoogleEmail());
        decode(send("PUT", path + "/me", luis, new Claim(dani)), 200);
        var split = decode(send("DELETE", path + "/players/" + dani + "/account", creator, null), 200);
        assertThat(split.players()).extracting(Player::name).containsExactlyInAnyOrder("Creador", "Dani", "Luis");
        assertThat(split.current().entries()).singleElement().extracting(Entry::name).isEqualTo("Dani");

        // «Soy nuevo» y juega: separarlo no crea otro jugador ni le quita nada, solo vuelve a preguntar.
        long mine = decode(send("GET", path, luis, null), 200).myPlayerId();
        decode(send("PUT", path + "/me", luis, new Claim(mine)), 200);
        String own = newTournament(path, creator);
        decode(send("PUT", own + "/attendance", luis, new Attendance(null, true)), 200);
        var table = decode(send("POST", own + "/guests", creator, new Guest("Bea")), 201).upcoming().stream()
                .filter(session -> own.endsWith("/" + session.id())).findFirst().orElseThrow();
        winner(own, creator, table, mine);
        var before = history(send("GET", path + "/history", creator, null));
        var asked = decode(send("DELETE", path + "/players/" + mine + "/account", creator, null), 200);
        assertThat(asked.players()).hasSize(4);
        assertThat(history(send("GET", path + "/history", creator, null)).getFirst().results())
                .isEqualTo(before.getFirst().results());
        var again = decode(send("GET", path, luis, null), 200);
        assertThat(again.myPlayerId()).isEqualTo(mine);
        assertThat(again.canSayWho()).isTrue();
    }

    @Test
    void aFullLeagueCanStillSeparateAPlayer() throws Exception {
        var creator = user("Creador");
        var luis = user("Luis");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Llena", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        long dani = playAndClose(path, creator, "Dani");
        memberships.join(league.id(), luis.getGoogleEmail());
        decode(send("PUT", path + "/me", luis, new Claim(dani)), 200);
        for (int i = 3; i <= 100; i++) {
            roster.save(app.porrapp.model.ScoreTrackerPlayer.builder().leagueId(league.id()).name("J" + i).position(i).build());
        }
        assertThat(decode(send("DELETE", path + "/players/" + dani + "/account", creator, null), 200).players())
                .hasSize(101).extracting(Player::name).contains("Dani", "Luis");
    }

    @Test
    void whoPlaysBeforeAnsweringIsStillAskedAndBringsThatTournamentAlong() throws Exception {
        var creator = user("Creador");
        var dani = user("Dani");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Sin contestar", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        long guest = playAndClose(path, creator, "Dani");
        memberships.join(league.id(), dani.getGoogleEmail());
        String tournament = newTournament(path, creator);
        decode(send("PUT", tournament + "/attendance", creator, new Attendance(null, true)), 200);
        var ready = decode(send("PUT", tournament + "/attendance", dani, new Attendance(null, true)), 200).current();
        var playing = command(tournament, creator, ready, Action.START, null);
        var fallen = command(tournament, creator, playing, Action.ELIMINATE, playing.entries().getFirst().playerId());
        command(tournament, creator, fallen, Action.CLOSE, null);

        assertThat(decode(send("GET", path, dani, null), 200).canSayWho()).isTrue();
        assertThat(decode(send("PUT", path + "/me", dani, new Claim(guest)), 200).canSayWho()).isFalse();
        assertThat(history(send("GET", path + "/history", dani, null))).hasSize(2)
                .allSatisfy(session -> assertThat(session.results().getFirst().playerId()).isEqualTo(guest));
    }

    @Test
    void onlyOneOfTwoAccountsTakesTheSameGuest() throws Exception {
        var creator = user("Creador");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("A la vez", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        long guest = playAndClose(path, creator, "Dani");
        var rivals = List.of(user("Uno"), user("Dos"));
        for (var one : rivals) memberships.join(league.id(), one.getGoogleEmail());
        var gate = new java.util.concurrent.CountDownLatch(1);
        var codes = new java.util.ArrayList<Integer>();
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var calls = rivals.stream().map(one -> pool.submit(() -> {
                gate.await();
                return send("PUT", path + "/me", one, new Claim(guest)).statusCode();
            })).toList();
            gate.countDown();
            for (var call : calls) codes.add(call.get());
        }
        assertThat(codes).containsExactlyInAnyOrder(200, 409);
        // Quien llega tarde conserva el suyo.
        assertThat(decode(send("GET", path, creator, null), 200).players()).hasSize(3).noneMatch(Player::guest);
    }

    @Test
    void repeatingTheOpeningAfterLosingTheAnswerKeepsOneTournament() throws Exception {
        var creator = user("Repite");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Reintento", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        var key = UUID.randomUUID();
        var first = new CreateSession(LocalDate.of(2026, 12, 18), settings, null, null, key);
        // Dos envíos a la vez, y otro después con la fecha corregida: un torneo, con lo último que se mandó.
        var other = new java.util.concurrent.FutureTask<>(() -> send("POST", path + "/sessions", creator, first).statusCode());
        Thread.ofVirtual().start(other);
        var opened = decode(send("POST", path + "/sessions", creator, first), 201).upcoming();
        assertThat(other.get()).isEqualTo(201);
        var corrected = new CreateSession(LocalDate.of(2026, 12, 19), settings, null, null, key);
        var answer = decode(send("POST", path + "/sessions", creator, corrected), 201);
        var repeated = answer.upcoming();
        assertThat(answer.openedId()).isEqualTo(opened.getFirst().id());
        assertThat(repeated).singleElement().satisfies(session -> {
            assertThat(session.id()).isEqualTo(opened.getFirst().id());
            assertThat(session.date()).isEqualTo(corrected.date());
        });
        // Con alguien ya apuntado, un reintento tardío no cambia nada.
        decode(send("PUT", path + "/sessions/" + repeated.getFirst().id() + "/attendance", creator, new Attendance(null, true)), 200);
        var late = decode(send("POST", path + "/sessions", creator, first), 201).upcoming();
        assertThat(late).singleElement().satisfies(session -> {
            assertThat(session.date()).isEqualTo(corrected.date());
            assertThat(session.entries()).hasSize(1);
        });
        // Otra clave, o ninguna (web antigua), sí es otro torneo.
        decode(send("POST", path + "/sessions", creator, new CreateSession(corrected.date(), settings, null, null, UUID.randomUUID())), 201);
        var third = decode(send("POST", path + "/sessions", creator, new CreateSession(corrected.date(), settings)), 201);
        assertThat(third.upcoming()).hasSize(3);
        assertThat(third.openedId()).isEqualTo(third.upcoming().stream().mapToLong(Session::id).max().orElseThrow());
        assertThat(decode(send("GET", path, creator, null), 200).openedId()).isNull();
    }

    @Test
    void twoClosingAtOnceCloseItOnlyOnce() throws Exception {
        var organizer = user("Cierra");
        var admin = user("También");
        var league = decode(send("POST", "/api/poker", organizer, new CreateLeague("Dos cierres", UUID.randomUUID())), 201);
        memberships.join(league.id(), admin.getGoogleEmail());
        memberships.setRole(league.id(), admin.getId(), organizer.getGoogleEmail(), "ADMIN");
        String path = "/api/poker/" + league.id();
        String tournament = newTournament(path, organizer);
        for (var player : List.of(organizer, admin)) {
            decode(send("PUT", tournament + "/attendance", player, new Attendance(null, true)), 200);
        }
        var playing = command(tournament, organizer, decode(send("GET", path, organizer, null), 200).current(), Action.START, null);
        var ready = command(tournament, organizer, playing, Action.ELIMINATE, playing.entries().getFirst().playerId());
        var close = new Command(Action.CLOSE, ready.revision(), null);

        assertThat(atOnce(tournament, organizer, close, admin, close)).containsExactlyInAnyOrder(200, 409);

        assertThat(history(send("GET", path + "/history", admin, null))).singleElement().satisfies(closed -> {
            assertThat(closed.results().stream().mapToLong(Result::prizeCents).sum()).isEqualTo(2000);
            assertThat(closed.revision()).isEqualTo(ready.revision() + 1);
        });
    }

    @Test
    void whoLeavesIsExpelledOrDeletesTheirAccountOnlyLosesTheirSeatInUnstartedTournaments() throws Exception {
        var creator = user("Queda");
        var leaver = user("Sale");
        var expelled = user("Expulsada");
        var erased = user("Borrada");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Bajas", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        var all = List.of(creator, leaver, expelled, erased);
        for (var member : all.subList(1, 4)) memberships.join(league.id(), member.getGoogleEmail());
        String closed = newTournament(path, creator);
        for (var player : all) decode(send("PUT", closed + "/attendance", player, new Attendance(null, true)), 200);
        long erasedPlayer = playerOf(decode(send("GET", path, creator, null), 200), erased);
        var session = command(closed, creator, decode(send("GET", path, creator, null), 200).current(), Action.START, null);
        for (var entry : session.entries()) {
            if (entry.playerId() != erasedPlayer) session = command(closed, creator, session, Action.ELIMINATE, entry.playerId());
        }
        command(closed, creator, session, Action.CLOSE, null);
        var before = money(history(send("GET", path + "/history", creator, null)).getFirst());
        String playing = newTournament(path, creator);
        for (var player : all) decode(send("PUT", playing + "/attendance", player, new Attendance(null, true)), 200);
        command(playing, creator, decode(send("GET", path, creator, null), 200).current(), Action.START, null);
        String next = newTournament(path, creator);
        for (var player : all) decode(send("PUT", next + "/attendance", player, new Attendance(null, true)), 200);
        long nextId = Long.parseLong(next.substring(next.lastIndexOf('/') + 1));
        long playingId = Long.parseLong(playing.substring(playing.lastIndexOf('/') + 1));

        assertThat(send("DELETE", "/api/groups/" + league.id() + "/leave", leaver, null).statusCode()).isEqualTo(200);
        assertThat(names(path, creator).get(nextId)).containsExactlyInAnyOrder("Queda", "Expulsada", "Borrada");
        assertThat(send("DELETE", "/api/groups/" + league.id() + "/members/" + expelled.getId(), creator, null).statusCode()).isEqualTo(200);
        assertThat(names(path, creator).get(nextId)).containsExactlyInAnyOrder("Queda", "Borrada");
        assertThat(decode(send("GET", path, creator, null), 200).players()).filteredOn(Player::left)
                .extracting(Player::name).containsExactlyInAnyOrder("Sale", "Expulsada");
        deletion.deleteAccount(erased.getGoogleEmail());

        assertThat(names(path, creator).get(nextId)).containsExactly("Queda");
        // Lo que ya se juega o se jugó no se toca: mismo bote, mismos premios y mismos nombres.
        assertThat(names(path, creator).get(playingId)).containsExactlyInAnyOrder("Queda", "Sale", "Expulsada", "Borrada");
        assertThat(money(history(send("GET", path + "/history", creator, null)).getFirst())).isEqualTo(before);
        assertThat(decode(send("GET", path, creator, null), 200).players()).filteredOn(player -> player.id() == erasedPlayer)
                .singleElement().satisfies(player -> {
                    assertThat(player.name()).isEqualTo("Borrada");
                    assertThat(player.guest()).isTrue();
                });
        assertThat(users.findByGoogleEmail(erased.getGoogleEmail())).isEmpty();
    }

    @Test
    void aGuestRemovedAndAddedAgainKeepsTheirTournaments() throws Exception {
        var creator = user("Vuelven");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Vuelven", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        long before = playAndClose(path, creator, "Dani");
        long other = playAndClose(path, creator, "Eva");
        var closed = history(send("GET", path + "/history", creator, null));
        decode(send("DELETE", path + "/players/" + before, creator, null), 200);

        long again = decode(send("POST", newTournament(path, creator) + "/guests", creator, new Guest("dani")), 201)
                .players().stream().filter(player -> player.name().equals("dani")).findFirst().orElseThrow().id();

        assertThat(again).isNotEqualTo(before);
        var now = history(send("GET", path + "/history", creator, null));
        assertThat(now.stream().flatMap(session -> session.results().stream()).map(Result::playerId).toList())
                .contains(again, other).doesNotContain(before);
        assertThat(now.stream().map(session -> session.results().stream().map(row -> List.of(row.place(),
                row.prizeCents(), row.points())).toList()).toList())
                .isEqualTo(closed.stream().map(session -> session.results().stream().map(row -> List.of(row.place(),
                        row.prizeCents(), row.points())).toList()).toList());
    }

    @Test
    void aGuestRemovedFromTheLeagueIsNotSeatedTwiceInAReopenedTournament() throws Exception {
        var creator = user("Reabren");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Reabren", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        long before = playAndClose(path, creator, "Kike");
        decode(send("DELETE", path + "/players/" + before, creator, null), 200);
        var closed = history(send("GET", path + "/history", creator, null)).getFirst();
        var reopened = decode(send("POST", path + "/history/" + closed.id() + "/reopen", creator,
                new Reopen(closed.revision())), 200).current();
        String tournament = path + "/sessions/" + closed.id();

        // Cambiar a otro por él tampoco lo sienta dos veces.
        assertThat(send("POST", tournament + "/commands", creator, new Command(Action.SWAP_PLAYER, reopened.revision(),
                reopened.entries().getFirst().playerId(), null, null, null, null, null, "Kike", null, null, null, null, null)).statusCode()).isEqualTo(409);
        var again = decode(send("POST", tournament + "/guests", creator, new Guest("Kike")), 201).current();

        assertThat(again.entries()).extracting(Entry::name).containsExactlyInAnyOrder("Reabren", "Kike");
        assertThat(again.entries()).extracting(Entry::playerId).doesNotContain(before);
    }

    @Test
    void openTournamentsOfTheSameDayGoByTimeAndClosedOnesByWhenTheyWereClosed() throws Exception {
        var creator = user("Horas");
        var league = decode(send("POST", "/api/poker", creator, new CreateLeague("Horas", UUID.randomUUID())), 201);
        String path = "/api/poker/" + league.id();
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        for (var time : java.util.Arrays.asList(java.time.LocalTime.of(22, 0), null, java.time.LocalTime.of(17, 0))) {
            decode(send("POST", path + "/sessions", creator,
                    new CreateSession(LocalDate.of(2026, 12, 18), settings, null, time)), 201);
        }
        var open = decode(send("GET", path, creator, null), 200).upcoming();
        assertThat(open).extracting(Session::time)
                .containsExactly(java.time.LocalTime.of(17, 0), java.time.LocalTime.of(22, 0), null);
        // Se cierran sin seguir la hora: primero el que no la tiene y al final el de las 17.
        for (var session : List.of(open.get(2), open.get(1), open.get(0))) {
            String tournament = path + "/sessions/" + session.id();
            decode(send("PUT", tournament + "/attendance", creator, new Attendance(null, true)), 200);
            var ready = decode(send("POST", tournament + "/guests", creator, new Guest("Rival " + session.id())), 201)
                    .upcoming().stream().filter(one -> one.id() == session.id()).findFirst().orElseThrow();
            var playing = decode(send("POST", tournament + "/commands", creator,
                    new Command(Action.START, ready.revision(), null)), 200).current();
            var won = command(tournament, creator, playing, Action.ELIMINATE, playing.entries().getLast().playerId());
            send("POST", tournament + "/commands", creator, new Command(Action.CLOSE, won.revision(), null));
        }
        assertThat(history(send("GET", path + "/history", creator, null))).extracting(Session::time)
                .containsExactly(java.time.LocalTime.of(17, 0), java.time.LocalTime.of(22, 0), null);
    }

    private String newTournament(String path, UserAccount creator) throws Exception {
        var settings = new Settings(1000, 10000, null, null, List.of(100), List.of(new BlindLevel(15, 25, 50, 0)));
        var known = decode(send("GET", path, creator, null), 200).upcoming().stream().map(Session::id).toList();
        return path + "/sessions/" + decode(send("POST", path + "/sessions", creator,
                new CreateSession(LocalDate.of(2026, 12, 18), settings)), 201).upcoming().stream().map(Session::id)
                .filter(id -> !known.contains(id)).findFirst().orElseThrow();
    }

    /** Un torneo cerrado que gana un invitado nuevo a quien organiza; devuelve el jugador del invitado. */
    private long playAndClose(String path, UserAccount creator, String guestName) throws Exception {
        String tournament = newTournament(path, creator);
        decode(send("PUT", tournament + "/attendance", creator, new Attendance(null, true)), 200);
        var ready = decode(send("POST", tournament + "/guests", creator, new Guest(guestName)), 201).current();
        var playing = command(tournament, creator, ready, Action.START, null);
        var fallen = command(tournament, creator, playing, Action.ELIMINATE, playing.entries().getFirst().playerId());
        command(tournament, creator, fallen, Action.CLOSE, null);
        return playing.entries().getLast().playerId();
    }

    /** Empieza un torneo de dos y lo cierra con ese ganador. */
    private void winner(String tournament, UserAccount creator, Session ready, long winner) throws Exception {
        var playing = command(tournament, creator, ready, Action.START, null);
        long loser = playing.entries().stream().map(Entry::playerId).filter(id -> id != winner).findFirst().orElseThrow();
        command(tournament, creator, command(tournament, creator, playing, Action.ELIMINATE, loser), Action.CLOSE, null);
    }

    /** Quién está en cada torneo abierto, por su nombre. */
    private java.util.Map<Long, java.util.Set<String>> names(String path, UserAccount user) throws Exception {
        return decode(send("GET", path, user, null), 200).upcoming().stream().collect(java.util.stream.Collectors.toMap(
                Session::id, session -> session.entries().stream().map(Entry::name).collect(java.util.stream.Collectors.toSet())));
    }

    /** Un torneo cerrado sin los números de jugador: nombre, puesto, lo pagado, premio y puntos. */
    private static List<Object> money(Session session) {
        return session.results().stream().<Object>map(row -> List.of(row.name(), row.place(), row.paidCents(),
                row.prizeCents(), row.points())).toList();
    }

    private static long playerOf(LeagueView view, UserAccount user) {
        return view.players().stream().filter(player -> user.getId().equals(player.userId())).findFirst().orElseThrow().id();
    }

    /** Un dispositivo conectado al WebSocket de la app, identificado (o no) como lo hace el cliente. */
    private final class Device implements java.net.http.WebSocket.Listener {
        private final java.util.concurrent.BlockingQueue<String> received = new java.util.concurrent.LinkedBlockingQueue<>();
        private final java.net.http.WebSocket socket;

        Device(UserAccount user) throws Exception {
            socket = http.newWebSocketBuilder()
                    .buildAsync(URI.create("ws://localhost:" + port + "/api/ws"), this).get(10, java.util.concurrent.TimeUnit.SECONDS);
            if (user != null) {
                socket.sendText(json.writeValueAsString(java.util.Map.of("type", "AUTH",
                        "token", jwt.generateAccessToken(user.getId(), user.getGoogleEmail()))), true).get();
            }
            // Los mensajes de una sesión se atienden en orden: con el PONG, la identificación ya está hecha.
            assertThat(quiet()).isTrue();
        }

        @Override
        public java.util.concurrent.CompletionStage<?> onText(java.net.http.WebSocket webSocket, CharSequence data, boolean last) {
            // Solo los avisos de póker y los PONG: los generales de otras pruebas (ligas públicas) no cuentan aquí.
            String frame = data.toString();
            if (frame.contains("POKER_UPDATED") || frame.contains("PONG")) {
                // Con los campos ordenados: el servidor no garantiza su orden.
                received.add(new java.util.TreeMap<>(json.readValue(frame, java.util.Map.class)).toString());
            }
            webSocket.request(1);
            return null;
        }

        String next() throws InterruptedException {
            return received.poll(10, java.util.concurrent.TimeUnit.SECONDS);
        }

        /** Verdadero si lo siguiente que llega es la respuesta a un PING enviado ahora: no había ningún aviso antes. */
        boolean quiet() throws Exception {
            socket.sendText("{\"type\":\"PING\"}", true).get();
            return "{type=PONG}".equals(next());
        }
    }

    private LeagueView decode(HttpResponse<String> response, int status) throws Exception {
        assertThat(response.statusCode()).as(response.body()).isEqualTo(status);
        return json.readValue(response.body(), LeagueView.class);
    }

    private UserAccount user(String label) {
        return users.save(UserAccount.builder().googleEmail(UUID.randomUUID() + "@test.invalid")
                .googleName(label).participantName(label).build());
    }

    private HttpResponse<String> send(String method, String path, UserAccount user, Object body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json");
        if (user != null) {
            request.header("Authorization", "Bearer " + jwt.generateAccessToken(user.getId(), user.getGoogleEmail()));
        }
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private record Guest(String name) {
    }
}
