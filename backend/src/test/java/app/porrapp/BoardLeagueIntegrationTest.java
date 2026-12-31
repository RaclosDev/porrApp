package app.porrapp;

import app.porrapp.config.DataInitializer;
import app.porrapp.config.JwtUtil;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.sync.SyncService;
import app.porrapp.service.tournament.TopScorerService;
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
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** La liga de juegos de punta a punta por HTTP: crear, apuntar varias hojas, ranking, historial, ver sin cuenta y torneo. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(locations = "file:src/main/resources/application.properties",
        properties = "app.jwt.secret=board-league-test-secret-0123456789-abcdefghijklmnop")
@Testcontainers(disabledWithoutDocker = true)
class BoardLeagueIntegrationTest {
    @Container @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:18-alpine")
            .withTmpFs(Map.of("/var/lib/postgresql", "rw"))
            .withCommand("postgres", "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off");

    @MockitoBean DataInitializer dataInitializer;
    @MockitoBean SyncService syncService;
    @MockitoBean TopScorerService topScorerService;
    @Autowired UserAccountRepository users;
    @Autowired JwtUtil jwt;
    @Autowired app.porrapp.repository.BoardNightRepository nights;
    @Autowired app.porrapp.repository.BoardMatchRepository matches;
    @Autowired app.porrapp.service.board.BoardNights boardNights;
    @LocalServerPort int port;
    private final ObjectMapper json = new ObjectMapper();
    private final HttpClient http = HttpClient.newHttpClient();

    @Test
    void aNightWithMusAndPolillaEndsInTheSeasonRanking() throws Exception {
        UserAccount ana = user("Ana");
        UserAccount bea = user("Bea");
        UserAccount outsider = user("Ajeno");
        JsonNode league = ok(send("POST", "/api/board", ana, Map.of("creationKey", UUID.randomUUID(), "name", "Los viernes",
                "players", List.of("Carlos", "Dani"))), 201);
        long id = league.get("id").asLong();
        String base = "/api/board/" + id;
        ok(send("POST", "/api/groups/join", bea, Map.of("joinCode", league.get("joinCode").asText())), 200);

        assertThat(send("GET", base, outsider, null).statusCode()).isEqualTo(404);

        JsonNode overview = ok(send("GET", base, ana, null), 200);
        Map<String, Long> player = new java.util.HashMap<>();
        overview.get("players").forEach(p -> player.put(p.get("name").asText(), p.get("id").asLong()));
        assertThat(player).containsKeys("Ana", "Bea", "Carlos", "Dani");
        assertThat(overview.get("myPlayerId").asLong()).isEqualTo(player.get("Ana"));

        // Catálogo sin cuenta y juegos desde plantilla.
        JsonNode found = ok(send("GET", "/api/board/catalog?q=polilla", null, null), 200);
        assertThat(found.get(0).get("key").asText()).isEqualTo("polilla-tramposa");
        long mus = ok(send("POST", base + "/games", bea, Map.of("templateKey", "mus")), 201).get("id").asLong();
        long polilla = ok(send("POST", base + "/games", ana, Map.of("templateKey", "polilla-tramposa")), 201)
                .get("id").asLong();

        // Mus por parejas: Ana y Bea contra Carlos y Dani, a 1 juego de 40 para acortar.
        ok(send("PUT", base + "/games/" + mus, ana, Map.of("rules", Map.of("teams", "TEAMS", "target", 1,
                "setPoints", 40, "fields", List.of(Map.of("key", "ordagos", "label", "Órdagos", "scope", "ROUND",
                        "type", "NUMBER"))))), 200);
        JsonNode musMatch = ok(send("POST", base + "/matches", bea, Map.of("gameId", mus,
                "sides", List.of(List.of(player.get("Ana"), player.get("Bea")),
                        List.of(player.get("Carlos"), player.get("Dani"))))), 201);
        long musId = musMatch.get("id").asLong();
        long us = musMatch.get("sides").get(0).get("id").asLong();
        long them = musMatch.get("sides").get(1).get("id").asLong();
        UUID retry = UUID.randomUUID();
        Map<String, Object> hand = Map.of("clientRequestId", retry, "values", List.of(
                Map.of("sideId", us, "points", 25, "extras", Map.of("ordagos", 1)),
                Map.of("sideId", them, "points", 10)));
        ok(send("POST", base + "/matches/" + musId + "/entries", bea, hand), 201);
        JsonNode again = ok(send("POST", base + "/matches/" + musId + "/entries", bea, hand), 201);
        assertThat(again.get("entries")).hasSize(1);
        JsonNode sheet = ok(send("POST", base + "/matches/" + musId + "/entries", ana, Map.of("values", List.of(
                Map.of("sideId", us, "points", 15), Map.of("sideId", them, "points", 0)))), 201);
        assertThat(sheet.get("state").get("finished").asBoolean()).isTrue();
        assertThat(sheet.get("state").get("sides").get(0).get("extras").get("ordagos").asInt()).isEqualTo(1);
        assertThat(sheet.get("status").asText()).isEqualTo("PLAYING");

        // Una corrección con versión vieja no pisa lo de otro móvil.
        long firstEntry = sheet.get("entries").get(0).get("id").asLong();
        assertThat(send("PUT", base + "/matches/" + musId + "/entries/" + firstEntry, ana, Map.of(
                "expectedVersion", 0, "values", List.of(Map.of("sideId", us, "points", 1)))).statusCode()).isEqualTo(409);

        JsonNode finished = ok(send("POST", base + "/matches/" + musId + "/finish", bea, Map.of()), 200);
        assertThat(finished.get("status").asText()).isEqualTo("FINISHED");
        assertThat(finished.get("sides").get(0).get("leaguePoints").asInt()).isEqualTo(3);
        assertThat(finished.get("canReopen").asBoolean()).isTrue();

        // Polilla tramposa: gana quien menos cartas tiene; dos partidas a la vez en la misma noche.
        JsonNode moth = ok(send("POST", base + "/matches", ana, Map.of("gameId", polilla, "sides", List.of(
                List.of(player.get("Ana")), List.of(player.get("Bea")), List.of(player.get("Carlos"))))), 201);
        long mothId = moth.get("id").asLong();
        List<Long> sides = new ArrayList<>();
        moth.get("sides").forEach(side -> sides.add(side.get("id").asLong()));
        ok(send("POST", base + "/matches/" + mothId + "/entries", ana, Map.of("values", List.of(
                Map.of("sideId", sides.get(0), "points", 4),
                Map.of("sideId", sides.get(1), "points", 0, "extras", Map.of("pillado", 1)),
                Map.of("sideId", sides.get(2), "points", 2)))), 201);
        assertThat(moth.get("number").asInt()).isEqualTo(2);
        JsonNode table = ok(send("GET", base, bea, null), 200);
        assertThat(table.get("playing")).hasSize(1);
        assertThat(table.get("tonight").get("matches")).hasSize(2);

        // Quien no tiene cuenta ve la hoja con el enlace, sin poder tocar nada.
        String token = moth.get("watchToken").asText();
        JsonNode watched = ok(send("GET", "/api/board/watch/" + token, null, null), 200);
        assertThat(watched.get("match").get("canEdit").asBoolean()).isFalse();
        assertThat(watched.get("match").get("watchToken").isNull()).isTrue();
        assertThat(send("GET", "/api/board/watch/nope", null, null).statusCode()).isEqualTo(404);

        ok(send("POST", base + "/matches/" + mothId + "/finish", bea, null), 200);

        // Ranking de la temporada: Bea ganó las dos (3 + 3), Ana el mus (3) y fue última en la polilla.
        JsonNode standings = ok(send("GET", base + "/standings", ana, null), 200);
        JsonNode first = standings.get("rows").get(0);
        assertThat(first.get("name").asText()).isEqualTo("Bea");
        assertThat(first.get("leaguePoints").asInt()).isEqualTo(6);
        assertThat(first.get("wins").asInt()).isEqualTo(2);
        List<String> ranked = new ArrayList<>();
        standings.get("rows").forEach(row -> ranked.add(row.get("name").asText()));
        assertThat(ranked).hasSize(4).startsWith("Bea", "Ana");
        JsonNode musOnly = ok(send("GET", base + "/standings?game=" + mus, ana, null), 200);
        assertThat(musOnly.get("rows")).hasSize(4);
        // La misma temporada contada por la media por partida y por las mejores noches.
        JsonNode average = ok(send("GET", base + "/standings?mode=AVERAGE", ana, null), 200);
        assertThat(average.get("mode").asText()).isEqualTo("AVERAGE");
        assertThat(average.get("minPlayed").asInt()).isEqualTo(1);
        assertThat(average.get("rows").get(0).get("name").asText()).isEqualTo("Bea");
        assertThat(average.get("rows").get(0).get("qualified").asBoolean()).isTrue();
        JsonNode best = ok(send("GET", base + "/standings?mode=BEST", ana, null), 200);
        assertThat(best.get("rows").get(0).get("leaguePoints").asInt()).isEqualTo(6);
        assertThat(ok(send("GET", base + "/standings?mode=raro", ana, null), 200).get("mode").asText())
                .isEqualTo("TOTAL");

        JsonNode history = ok(send("GET", base + "/history", ana, null), 200);
        assertThat(history.get("nights")).hasSize(1);
        assertThat(history.get("nights").get(0).get("scores").get(0).get("name").asText()).isEqualTo("Bea");

        JsonNode profile = ok(send("GET", base + "/players/" + player.get("Bea"), ana, null), 200);
        assertThat(profile.get("played").asInt()).isEqualTo(2);
        assertThat(profile.get("wins").asInt()).isEqualTo(2);
        assertThat(profile.get("streak").asInt()).isEqualTo(2);

        // Revancha y reabrir.
        JsonNode rematch = ok(send("POST", base + "/matches/" + musId + "/rematch", ana, null), 201);
        assertThat(rematch.get("sides")).hasSize(2);
        assertThat(rematch.get("sides").get(0).get("playerIds")).hasSize(2);
        JsonNode reopened = ok(send("POST", base + "/matches/" + musId + "/reopen", bea, null), 200);
        assertThat(reopened.get("status").asText()).isEqualTo("PLAYING");
        assertThat(reopened.get("sides").get(0).get("leaguePoints").isNull()).isTrue();

        // Solo el administrador borra una partida terminada.
        assertThat(send("DELETE", base + "/matches/" + mothId, bea, null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", base + "/matches/" + mothId, ana, null).statusCode()).isEqualTo(200);
    }

    @Test
    void twoNextRoundsAtOncePairTheRoundOnlyOnce() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("creationKey", UUID.randomUUID(), "name", "Ajedrez a la vez",
                "players", List.of("Bruno", "Cris", "Diego"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> everyone = new ArrayList<>();
        league.get("players").forEach(p -> everyone.add(p.get("id").asLong()));
        long magic = ok(send("POST", base + "/games", owner, Map.of("templateKey", "magic-the-gathering")), 201)
                .get("id").asLong();
        JsonNode tournament = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE",
                "gameId", magic, "playerIds", everyone)), 201);
        long nightId = tournament.get("nightId").asLong();
        for (JsonNode match : tournament.get("matches")) {
            if (!"PLAYING".equals(match.get("status").asText())) continue;
            long matchId = match.get("id").asLong();
            for (int game = 0; game < 2; game++) {
                ok(send("POST", base + "/matches/" + matchId + "/entries", owner, Map.of("values", List.of(
                        Map.of("sideId", match.get("sides").get(0).get("id").asLong(), "won", true),
                        Map.of("sideId", match.get("sides").get(1).get("id").asLong(), "won", false)))), 201);
            }
            ok(send("POST", base + "/matches/" + matchId + "/finish", owner, null), 200);
        }

        String next = base + "/nights/" + nightId + "/tournament/next";
        var gate = new java.util.concurrent.CountDownLatch(1);
        List<java.util.concurrent.Future<Integer>> calls = new ArrayList<>();
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(4)) {
            for (int call = 0; call < 4; call++) {
                calls.add(pool.submit(() -> {
                    gate.await();
                    return send("POST", next, owner, null).statusCode();
                }));
            }
            gate.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (var call : calls) statuses.add(call.get());
            assertThat(statuses).containsExactlyInAnyOrder(200, 409, 409, 409);
        }

        // Con la respuesta perdida, pedir otra vez la misma ronda la devuelve; la siguiente sigue esperando.
        ok(send("POST", next + "?round=2", owner, null), 200);
        assertThat(send("POST", next + "?round=3", owner, null).statusCode()).isEqualTo(409);
        JsonNode current = ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200);
        assertThat(current.get("round").asInt()).isEqualTo(2);
        assertThat(current.get("matches")).hasSize(4);

        // Un cruce no se deshace: ni los dos juntos ni con otro.
        JsonNode open = null;
        for (JsonNode match : current.get("matches")) if ("PLAYING".equals(match.get("status").asText())) open = match;
        long a = open.get("sides").get(0).get("playerIds").get(0).asLong();
        long b = open.get("sides").get(1).get("playerIds").get(0).asLong();
        long other = everyone.stream().filter(id -> id != a && id != b).findFirst().orElseThrow();
        String sides = base + "/matches/" + open.get("id").asLong() + "/sides";
        for (List<List<Long>> wrong : List.of(List.of(List.of(a, b)), List.of(List.of(a, b), List.of(other)),
                List.of(List.of(a), List.of(other)))) {
            assertThat(send("PUT", sides, owner, Map.of("sides", wrong)).statusCode()).isEqualTo(409);
        }
        ok(send("PUT", sides, owner, Map.of("sides", List.of(List.of(b), List.of(a)))), 200);
    }

    @Test
    void anOneOnOneTournamentPairsRoundsAndBuildsATable() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("creationKey", UUID.randomUUID(), "name", "Magic los jueves",
                "players", List.of("Bruno", "Cris", "Diego"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> everyone = new ArrayList<>();
        league.get("players").forEach(p -> everyone.add(p.get("id").asLong()));
        long magic = ok(send("POST", base + "/games", owner, Map.of("templateKey", "magic-the-gathering")), 201)
                .get("id").asLong();

        JsonNode tournament = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE",
                "gameId", magic, "playerIds", everyone)), 201);
        long nightId = tournament.get("nightId").asLong();
        assertThat(tournament.get("round").asInt()).isEqualTo(1);
        assertThat(tournament.get("matches")).hasSize(2);
        assertThat(send("POST", base + "/nights/" + nightId + "/tournament/next", owner, null).statusCode())
                .isEqualTo(409);

        for (int round = 1; round <= 3; round++) {
            JsonNode current = ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200);
            for (JsonNode match : current.get("matches")) {
                if (!"PLAYING".equals(match.get("status").asText())) continue;
                long matchId = match.get("id").asLong();
                long winner = match.get("sides").get(0).get("id").asLong();
                long loser = match.get("sides").get(1).get("id").asLong();
                for (int game = 0; game < 2; game++) {
                    ok(send("POST", base + "/matches/" + matchId + "/entries", owner, Map.of("values", List.of(
                            Map.of("sideId", winner, "won", true), Map.of("sideId", loser, "won", false)))), 201);
                }
                ok(send("POST", base + "/matches/" + matchId + "/finish", owner, null), 200);
            }
            if (round < 3) ok(send("POST", base + "/nights/" + nightId + "/tournament/next", owner, null), 200);
        }
        JsonNode done = ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200);
        assertThat(done.get("finished").asBoolean()).isTrue();
        assertThat(done.get("matches")).hasSize(6);
        int points = 0;
        for (JsonNode row : done.get("table")) points += row.get("points").asInt();
        assertThat(points).isEqualTo(18);

        // Al reabrir una partida de la primera ronda, el torneo deja de estar terminado hasta que se cierre.
        long early = done.get("matches").get(0).get("id").asLong();
        ok(send("POST", base + "/matches/" + early + "/reopen", owner, null), 200);
        assertThat(ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200)
                .get("finished").asBoolean()).isFalse();
        ok(send("POST", base + "/matches/" + early + "/finish", owner, null), 200);
        assertThat(ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200)
                .get("finished").asBoolean()).isTrue();

        // Una partida suelta del torneo no se quita; el administrador cancela el torneo entero y puede hacer otro.
        UserAccount guest = user("Invitada");
        ok(send("POST", "/api/groups/join", guest, Map.of("joinCode", league.get("joinCode").asText())), 200);
        assertThat(send("DELETE", base + "/matches/" + early, owner, null).statusCode()).isEqualTo(409);
        JsonNode loose = ok(send("POST", base + "/matches", owner, Map.of("gameId", magic, "sides", List.of(
                List.of(everyone.get(0)), List.of(everyone.get(1))))), 201);
        String tournamentPath = base + "/nights/" + nightId + "/tournament";
        assertThat(send("DELETE", tournamentPath, guest, null).statusCode()).isEqualTo(403);
        assertThat(send("DELETE", tournamentPath, owner, null).statusCode()).isEqualTo(204);
        assertThat(send("GET", tournamentPath, owner, null).statusCode()).isEqualTo(404);
        assertThat(send("GET", base + "/matches/" + loose.get("id").asLong(), owner, null).statusCode()).isEqualTo(200);
        assertThat(ok(send("GET", base + "/standings?season=all", owner, null), 200).get("rows")).isEmpty();
        JsonNode again = ok(send("POST", base + "/tournaments", owner, Map.of("format", "SWISS",
                "gameId", magic, "playerIds", everyone.subList(0, 3))), 201);
        assertThat(again.get("table")).hasSize(3);
        assertThat(again.get("matches").get(0).get("number").asInt()).isGreaterThan(loose.get("number").asInt());
    }

    @Test
    void swissAndKnockoutTournamentsAdvanceRoundByRound() throws Exception {
        UserAccount owner = user("Juez");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("creationKey", UUID.randomUUID(), "name", "Ajedrez",
                "players", List.of("B", "C", "D", "E"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> everyone = new ArrayList<>();
        league.get("players").forEach(p -> everyone.add(p.get("id").asLong()));
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();

        JsonNode swiss = ok(send("POST", base + "/tournaments", owner, Map.of("format", "SWISS", "gameId", chess,
                "playerIds", everyone, "title", "Suizo de diciembre")), 201);
        long nightId = swiss.get("nightId").asLong();
        assertThat(send("POST", base + "/tournaments", owner, Map.of("format", "KNOCKOUT", "gameId", chess,
                "playerIds", everyone)).statusCode()).isEqualTo(409);
        playRound(base, owner, nightId, true);
        JsonNode second = ok(send("POST", base + "/nights/" + nightId + "/tournament/next", owner, null), 200);
        assertThat(second.get("round").asInt()).isEqualTo(2);
        playRound(base, owner, nightId, false);
        ok(send("POST", base + "/nights/" + nightId + "/tournament/next", owner, null), 200);
        playRound(base, owner, nightId, true);
        JsonNode afterSwiss = ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200);
        assertThat(afterSwiss.get("finished").asBoolean()).isTrue();
        assertThat(afterSwiss.get("table")).hasSize(5);

        // Eliminatoria en otra liga (una quedada con torneo por día).
        JsonNode other = ok(send("POST", "/api/board", owner, Map.of("creationKey", UUID.randomUUID(), "name", "Futbolín",
                "players", List.of("X", "Y", "Z"))), 201);
        String otherBase = "/api/board/" + other.get("id").asLong();
        List<Long> four = new ArrayList<>();
        other.get("players").forEach(p -> four.add(p.get("id").asLong()));
        long foos = ok(send("POST", otherBase + "/games", owner, Map.of("templateKey", "futbolin")), 201).get("id").asLong();
        JsonNode knockout = ok(send("POST", otherBase + "/tournaments", owner, Map.of("format", "KNOCKOUT",
                "gameId", foos, "playerIds", four)), 201);
        long koNight = knockout.get("nightId").asLong();
        // Mientras no se empareje la siguiente, sí se corrige.
        playRound(otherBase, owner, koNight, true);
        long early = knockout.get("matches").get(0).get("id").asLong();
        assertThat(ok(send("POST", otherBase + "/matches/" + early + "/reopen", owner, null), 200)
                .get("status").asText()).isEqualTo("PLAYING");
        ok(send("POST", otherBase + "/matches/" + early + "/finish", owner, null), 200);
        JsonNode final_ = ok(send("POST", otherBase + "/nights/" + koNight + "/tournament/next", owner, null), 200);
        assertThat(final_.get("round").asInt()).isEqualTo(2);
        // Con la final emparejada, una semifinal ya no se reabre, ni se le cambia el puesto ni se borra.
        JsonNode semi = null;
        for (JsonNode match : final_.get("matches")) if (match.get("tournamentRound").asInt() == 1) semi = match;
        String semiPath = otherBase + "/matches/" + semi.get("id").asLong();
        assertThat(ok(send("GET", semiPath, owner, null), 200).get("canReopen").asBoolean()).isFalse();
        var reopened = send("POST", semiPath + "/reopen", owner, null);
        assertThat(reopened.statusCode()).isEqualTo(409);
        assertThat(reopened.body()).contains("La ronda siguiente ya está emparejada");
        assertThat(send("POST", semiPath + "/finish", owner, Map.of("placements", Map.of(
                semi.get("sides").get(0).get("id").asText(), 2, semi.get("sides").get(1).get("id").asText(), 1)))
                .statusCode()).isEqualTo(409);
        assertThat(send("DELETE", semiPath, owner, null).statusCode()).isEqualTo(409);
        assertThat(ok(send("GET", semiPath, owner, null), 200).get("status").asText()).isEqualTo("FINISHED");
        playRound(otherBase, owner, koNight, true);
        JsonNode champion = ok(send("GET", otherBase + "/nights/" + koNight + "/tournament", owner, null), 200);
        assertThat(champion.get("finished").asBoolean()).isTrue();
        assertThat(send("POST", otherBase + "/nights/" + koNight + "/tournament/next", owner, null).statusCode())
                .isEqualTo(409);

        // Con tres, uno descansa: cuente como cuente, el que cae en la final queda por delante del que cayó antes.
        assertThat(send("DELETE", otherBase + "/nights/" + koNight + "/tournament", owner, null).statusCode())
                .isEqualTo(204);
        long threeNight = ok(send("POST", otherBase + "/tournaments", owner, Map.of("format", "KNOCKOUT",
                "gameId", foos, "playerIds", four.subList(0, 3))), 201).get("nightId").asLong();
        playRound(otherBase, owner, threeNight, true);
        ok(send("POST", otherBase + "/nights/" + threeNight + "/tournament/next", owner, null), 200);
        playRound(otherBase, owner, threeNight, true);
        JsonNode three = ok(send("GET", otherBase + "/nights/" + threeNight + "/tournament", owner, null), 200);
        assertThat(three.get("finished").asBoolean()).isTrue();
        assertThat(three.get("table").get(0).get("points").asInt()).isEqualTo(6);
        assertThat(three.get("table").get(1).get("points").asInt()).isEqualTo(3);
        assertThat(three.get("table").get(2).get("points").asInt()).isZero();
    }

    /** Termina las partidas en juego del torneo: gana el primero o, si se pide, empatan a puntos. */
    private void playRound(String base, UserAccount owner, long nightId, boolean decisive) throws Exception {
        JsonNode current = ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200);
        for (JsonNode match : current.get("matches")) {
            if (!"PLAYING".equals(match.get("status").asText())) continue;
            long matchId = match.get("id").asLong();
            long a = match.get("sides").get(0).get("id").asLong();
            long b = match.get("sides").get(1).get("id").asLong();
            ok(send("POST", base + "/matches/" + matchId + "/entries", owner, Map.of("values", List.of(
                    Map.of("sideId", a, "points", decisive ? 3 : 1), Map.of("sideId", b, "points", 1)))), 201);
            JsonNode after = ok(send("GET", base + "/matches/" + matchId, owner, null), 200);
            assertThat(after.get("status").asText()).isEqualTo("FINISHED");
        }
    }

    @Test
    void playersGamesNightsAndFieldsAreManagedByMembers() throws Exception {
        UserAccount admin = user("Admin");
        UserAccount member = user("Miembro");
        JsonNode league = ok(send("POST", "/api/board", admin, Map.of("creationKey", UUID.randomUUID(), "name", "Catán semanal",
                "players", List.of("Invitado"))), 201);
        long id = league.get("id").asLong();
        String base = "/api/board/" + id;
        ok(send("POST", "/api/groups/join", member, Map.of("joinCode", league.get("joinCode").asText())), 200);
        assertThat(ok(send("GET", "/api/board", member, null), 200)).hasSize(1);

        JsonNode withExtra = ok(send("POST", base + "/players", member, Map.of("name", "Repetido")), 201);
        assertThat(send("POST", base + "/players", member, Map.of("name", "repetido")).statusCode()).isEqualTo(400);
        Map<String, Long> player = new java.util.HashMap<>();
        withExtra.get("players").forEach(p -> player.put(p.get("name").asText(), p.get("id").asLong()));
        ok(send("PUT", base + "/players/" + player.get("Repetido"), admin, Map.of("name", "Otro")), 200);
        assertThat(send("PUT", base + "/players/" + player.get("Invitado"), member, Map.of("name", "X")).statusCode())
                .isEqualTo(403);

        // El miembro dice que es «Invitado»: el jugador que se le creó al entrar sobra y se quita.
        JsonNode claimed = ok(send("PUT", base + "/me", member, Map.of("playerId", player.get("Invitado"))), 200);
        assertThat(claimed.get("myPlayerId").asLong()).isEqualTo(player.get("Invitado"));
        assertThat(claimed.get("players")).hasSize(3);

        // Catán con datos extra: color de cada uno y expansión de la partida.
        long catan = ok(send("POST", base + "/games", member, Map.of("templateKey", "catan")), 201).get("id").asLong();
        assertThat(send("POST", base + "/games", member, Map.of("name", "catán", "sheet", "FINAL")).statusCode())
                .isEqualTo(400);
        JsonNode match = ok(send("POST", base + "/matches", member, Map.of("gameId", catan,
                "sides", List.of(List.of(player.get("Admin")), List.of(player.get("Invitado")), List.of(player.get("Repetido"))),
                "fields", Map.of("expansion", "Navegantes"))), 201);
        long matchId = match.get("id").asLong();
        long first = match.get("sides").get(0).get("id").asLong();
        long second = match.get("sides").get(1).get("id").asLong();
        long third = match.get("sides").get(2).get("id").asLong();
        assertThat(match.get("fields").get("expansion").asText()).isEqualTo("Navegantes");
        assertThat(send("PUT", base + "/matches/" + matchId + "/fields", member, Map.of("fields",
                Map.of("inventado", "x"))).statusCode()).isEqualTo(400);
        ok(send("PUT", base + "/matches/" + matchId + "/fields", member, Map.of("sideFields", Map.of(
                String.valueOf(first), Map.of("color", "Rojo", "empezo", "true"),
                String.valueOf(second), Map.of("color", "Azul")))), 200);
        ok(send("PUT", base + "/matches/" + matchId + "/sides", member, Map.of("sides", List.of(
                List.of(player.get("Admin")), List.of(player.get("Invitado")), List.of(player.get("Repetido"))))), 200);
        JsonNode regrouped = ok(send("GET", base + "/matches/" + matchId, member, null), 200);
        first = regrouped.get("sides").get(0).get("id").asLong();
        second = regrouped.get("sides").get(1).get("id").asLong();
        third = regrouped.get("sides").get(2).get("id").asLong();
        ok(send("PUT", base + "/matches/" + matchId + "/fields", member, Map.of("sideFields", Map.of(
                String.valueOf(first), Map.of("color", "Rojo")))), 200);
        JsonNode result = ok(send("POST", base + "/matches/" + matchId + "/entries", member, Map.of("values", List.of(
                Map.of("sideId", first, "points", 10), Map.of("sideId", second, "points", 8),
                Map.of("sideId", third, "points", 6)))), 201);
        assertThat(result.get("status").asText()).isEqualTo("FINISHED");
        assertThat(send("POST", base + "/matches/" + matchId + "/entries", member, Map.of("values", List.of(
                Map.of("sideId", first, "points", 1)))).statusCode()).isEqualTo(409);

        // El administrador corrige los puestos a mano; un miembro no puede.
        assertThat(send("POST", base + "/matches/" + matchId + "/finish", member, Map.of("placements",
                Map.of(String.valueOf(second), 1))).statusCode()).isEqualTo(403);
        JsonNode fixed = ok(send("POST", base + "/matches/" + matchId + "/finish", admin, Map.of("placements",
                Map.of(String.valueOf(first), 2, String.valueOf(second), 1, String.valueOf(third), 3))), 200);
        assertThat(fixed.get("sides").get(1).get("placement").asInt()).isEqualTo(1);

        JsonNode profile = ok(send("GET", base + "/players/" + player.get("Admin"), member, null), 200);
        assertThat(profile.get("fieldStats")).isNotEmpty();
        assertThat(profile.get("rivals")).hasSize(2);
        assertThat(ok(send("GET", base + "/standings?season=all", member, null), 200).get("games")).hasSize(1);
        assertThat(send("GET", base + "/history?cursor=mal", member, null).statusCode()).isEqualTo(400);

        // Con los puntos de liga a mano, la partida no se cierra sola: los reparte quien la termina.
        long byHand = ok(send("POST", base + "/games", member, Map.of("name", "A mano", "sheet", "FINAL",
                "rules", Map.of("leagueSystem", "MANUAL"))), 201).get("id").asLong();
        JsonNode handMatch = ok(send("POST", base + "/matches", member, Map.of("gameId", byHand, "sides", List.of(
                List.of(player.get("Admin")), List.of(player.get("Invitado"))))), 201);
        long handId = handMatch.get("id").asLong();
        long one = handMatch.get("sides").get(0).get("id").asLong();
        long two = handMatch.get("sides").get(1).get("id").asLong();
        JsonNode stillOpen = ok(send("POST", base + "/matches/" + handId + "/entries", member, Map.of("values",
                List.of(Map.of("sideId", one, "points", 5), Map.of("sideId", two, "points", 9)))), 201);
        assertThat(stillOpen.get("status").asText()).isEqualTo("PLAYING");
        JsonNode closed = ok(send("POST", base + "/matches/" + handId + "/finish", member, Map.of("points",
                Map.of(String.valueOf(one), 4, String.valueOf(two), 7))), 200);
        assertThat(closed.get("status").asText()).isEqualTo("FINISHED");
        assertThat(closed.get("sides").get(0).get("leaguePoints").asInt()).isEqualTo(4);
        assertThat(closed.get("sides").get(1).get("leaguePoints").asInt()).isEqualTo(7);

        // En solitario se cierra sola y se guarda, pero no toca el ranking ni las victorias.
        String rankingBefore = ok(send("GET", base + "/standings", member, null), 200).get("rows").toString();
        int playedBefore = ok(send("GET", base + "/players/" + player.get("Admin"), member, null), 200)
                .get("played").asInt();
        JsonNode soloMatch = ok(send("POST", base + "/matches", member, Map.of("gameId", byHand, "sides",
                List.of(List.of(player.get("Admin"))))), 201);
        JsonNode soloDone = ok(send("POST", base + "/matches/" + soloMatch.get("id").asLong() + "/entries", member,
                Map.of("values", List.of(Map.of("sideId", soloMatch.get("sides").get(0).get("id").asLong(),
                        "points", 99)))), 201);
        assertThat(soloDone.get("status").asText()).isEqualTo("FINISHED");
        assertThat(soloDone.get("sides").get(0).get("leaguePoints").asInt()).isZero();
        assertThat(ok(send("GET", base + "/standings", member, null), 200).get("rows").toString())
                .isEqualTo(rankingBefore);
        assertThat(ok(send("GET", base + "/players/" + player.get("Admin"), member, null), 200)
                .get("played").asInt()).isEqualTo(playedBefore);
        // Si gana quien menos suma (un puzle contra el reloj), la mejor marca es la más baja.
        long puzzle = ok(send("POST", base + "/games", member, Map.of("name", "Puzle", "sheet", "FINAL",
                "rules", Map.of("direction", "LOW"))), 201).get("id").asLong();
        for (int minutes : new int[]{25, 30}) {
            JsonNode run = ok(send("POST", base + "/matches", member, Map.of("gameId", puzzle, "sides",
                    List.of(List.of(player.get("Admin"))))), 201);
            ok(send("POST", base + "/matches/" + run.get("id").asLong() + "/entries", member, Map.of("values",
                    List.of(Map.of("sideId", run.get("sides").get(0).get("id").asLong(), "points", minutes)))), 201);
        }
        for (JsonNode game : ok(send("GET", base + "/players/" + player.get("Admin"), member, null), 200).get("games")) {
            if (game.get("gameId").asLong() == puzzle) assertThat(game.get("bestTotal").asLong()).isEqualTo(25);
        }
        // Si gana quien menos suma, sus puntos no pueden ser los de liga: se guarda con el reparto por defecto.
        JsonNode fewest = ok(send("POST", base + "/games", member, Map.of("name", "Quien menos", "sheet", "FINAL",
                "rules", Map.of("direction", "LOW", "leagueSystem", "GAME"))), 201);
        assertThat(fewest.get("rules").get("leagueSystem").isNull()).isTrue();
        assertThat(send("POST", base + "/games", member, Map.of("name", "Raro", "sheet", "FINAL",
                "rules", Map.of("mode", "INVENTADO"))).statusCode()).isEqualTo(400);
        assertThat(send("POST", base + "/games", member, Map.of("name", "Pesado", "sheet", "FINAL",
                "rules", Map.of("weight", 9))).statusCode()).isEqualTo(400);

        // Quedada programada con asistencia.
        String nextWeek = java.time.LocalDate.now().plusDays(7).toString();
        JsonNode scheduled = ok(send("POST", base + "/nights", member, Map.of("playedOn", nextWeek,
                "title", "Catán del viernes")), 201);
        long nightId = scheduled.get("upcoming").get(0).get("id").asLong();
        ok(send("PUT", base + "/nights/" + nightId + "/answer", member, Map.of("playerId", player.get("Invitado"),
                "answer", "YES")), 200);
        assertThat(send("PUT", base + "/nights/" + nightId + "/answer", member, Map.of("playerId",
                player.get("Admin"), "answer", "YES")).statusCode()).isEqualTo(403);
        assertThat(send("POST", base + "/nights", member, Map.of("playedOn", "2000-01-01")).statusCode()).isEqualTo(400);
        // Otra persona no le pisa el nombre; quien la programó sí puede cambiarlo.
        HttpResponse<String> taken = send("POST", base + "/nights", admin, Map.of("playedOn", nextWeek, "title", "Otra"));
        assertThat(taken.statusCode()).isEqualTo(409);
        assertThat(taken.body()).contains("Ese día ya hay una quedada: Catán del viernes");
        assertThat(ok(send("POST", base + "/nights", member, Map.of("playedOn", nextWeek, "title", "Catán a las ocho")),
                201).get("upcoming").get(0).get("title").asText()).isEqualTo("Catán a las ocho");
        // Quien la programó y el administrador la pueden quitar; los demás ven que no.
        UserAccount other = user("Tercero");
        ok(send("POST", "/api/groups/join", other, Map.of("joinCode", league.get("joinCode").asText())), 200);
        assertThat(ok(send("GET", base, member, null), 200).get("upcoming").get(0).get("canDelete").asBoolean()).isTrue();
        assertThat(ok(send("GET", base, admin, null), 200).get("upcoming").get(0).get("canDelete").asBoolean()).isTrue();
        assertThat(ok(send("GET", base, other, null), 200).get("upcoming").get(0).get("canDelete").asBoolean()).isFalse();
        assertThat(send("DELETE", base + "/nights/" + nightId, other, null).statusCode()).isEqualTo(403);
        ok(send("DELETE", "/api/board/" + id + "/membership", other, null), 200);
        ok(send("DELETE", base + "/nights/" + nightId, member, null), 200);

        // Juntar jugadores, borrar juego y salir.
        ok(send("PUT", base + "/games/" + catan, member, Map.of("name", "Catán con amigos")), 200);
        long spare = ok(send("POST", base + "/players", admin, Map.of("name", "Sobra")), 201).get("players")
                .get(4).get("id").asLong();
        ok(send("DELETE", base + "/players/" + spare, admin, null), 200);
        assertThat(send("POST", base + "/players/" + player.get("Repetido") + "/merge", admin,
                Map.of("intoPlayerId", player.get("Invitado"))).statusCode()).isEqualTo(409);
        assertThat(send("DELETE", base + "/games/" + catan, member, null).statusCode()).isEqualTo(403);
        ok(send("DELETE", base + "/games/" + catan, admin, null), 200);
        ok(send("DELETE", base + "/membership", member, null), 200);
        assertThat(send("GET", base, member, null).statusCode()).isEqualTo(404);
        ok(send("DELETE", "/api/groups/" + id, admin, null), 200);
        assertThat(send("GET", base, admin, null).statusCode()).isEqualTo(404);
    }

    @Test
    void creatingTwiceWithTheSameKeyGivesOneLeague() throws Exception {
        UserAccount owner = user("Doble toque");
        UUID key = UUID.randomUUID();
        Map<String, Object> body = Map.of("name", "Los del jueves", "players", List.of("Carlos"), "creationKey", key);
        JsonNode first = ok(send("POST", "/api/board", owner, body), 201);
        JsonNode second = ok(send("POST", "/api/board", owner, body), 201);

        assertThat(second.get("id").asLong()).isEqualTo(first.get("id").asLong());
        assertThat(second.get("players")).hasSize(2);
        assertThat(ok(send("GET", "/api/board", owner, null), 200)).hasSize(1);

        // Otra clave es otra liga; sin clave (una aplicación abierta desde antes) se crea como siempre.
        ok(send("POST", "/api/board", owner, Map.of("name", "Los del jueves", "creationKey", UUID.randomUUID())), 201);
        assertThat(ok(send("GET", "/api/board", owner, null), 200)).hasSize(2);
        ok(send("POST", "/api/board", owner, Map.of("name", "Sin clave")), 201);
        assertThat(ok(send("GET", "/api/board", owner, null), 200)).hasSize(3);
    }

    @Test
    void anyoneBreaksATieAndInACoopEachOneHasTheirOwnRole() throws Exception {
        UserAccount ana = user("Ana");
        UserAccount bea = user("Bea");
        UserAccount outsider = user("Otro");
        JsonNode league = ok(send("POST", "/api/board", ana, Map.of("creationKey", UUID.randomUUID(),
                "name", "Desempates", "players", List.of("Carlos", "Dani"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        ok(send("POST", "/api/groups/join", bea, Map.of("joinCode", league.get("joinCode").asText())), 200);
        Map<String, Long> player = new java.util.HashMap<>();
        ok(send("GET", base, ana, null), 200).get("players")
                .forEach(p -> player.put(p.get("name").asText(), p.get("id").asLong()));
        long azul = ok(send("POST", base + "/games", ana, Map.of("templateKey", "azul")), 201).get("id").asLong();
        JsonNode match = ok(send("POST", base + "/matches", ana, Map.of("gameId", azul, "sides", List.of(
                List.of(player.get("Ana")), List.of(player.get("Bea")), List.of(player.get("Carlos"))))), 201);
        String sheet = base + "/matches/" + match.get("id").asLong();
        long first = match.get("sides").get(0).get("id").asLong();
        long second = match.get("sides").get(1).get("id").asLong();
        long third = match.get("sides").get(2).get("id").asLong();
        JsonNode tied = ok(send("POST", sheet + "/entries", ana, Map.of("values", List.of(
                Map.of("sideId", first, "points", 60), Map.of("sideId", second, "points", 60),
                Map.of("sideId", third, "points", 41)))), 201);
        assertThat(tied.get("status").asText()).isEqualTo("FINISHED");

        assertThat(send("POST", sheet + "/finish", outsider, Map.of("winner", second)).statusCode()).isEqualTo(404);
        assertThat(send("POST", sheet + "/finish", bea, Map.of("winner", 999999)).statusCode()).isEqualTo(400);
        // Bea no administra la liga: el desempate lo pone cualquiera que juegue; los puestos a mano, no.
        assertThat(send("POST", sheet + "/finish", bea, Map.of("placements", Map.of(second, 1))).statusCode()).isEqualTo(403);
        JsonNode untied = ok(send("POST", sheet + "/finish", bea, Map.of("winner", second)), 200);
        assertThat(untied.get("sides").get(0).get("placement").asInt()).isEqualTo(2);
        assertThat(untied.get("sides").get(1).get("placement").asInt()).isEqualTo(1);
        assertThat(untied.get("sides").get(1).get("leaguePoints").asInt()).isEqualTo(3);
        assertThat(untied.get("sides").get(2).get("placement").asInt()).isEqualTo(3);
        assertThat(ok(send("GET", sheet, ana, null), 200).get("state").get("leaderSideIds").get(0).asLong()).isEqualTo(second);

        long pandemic = ok(send("POST", base + "/games", ana, Map.of("templateKey", "pandemic")), 201).get("id").asLong();
        JsonNode coop = ok(send("POST", base + "/matches", ana, Map.of("gameId", pandemic, "sides", List.of(
                List.of(player.get("Ana"), player.get("Carlos"))))), 201);
        String coopSheet = base + "/matches/" + coop.get("id").asLong();
        long group = coop.get("sides").get(0).get("id").asLong();
        Map<String, String> roles = Map.of("rol#" + player.get("Ana"), "Médico", "rol#" + player.get("Carlos"), "Científica",
                "rol#" + player.get("Dani"), "Piloto");
        JsonNode dressed = ok(send("PUT", coopSheet + "/fields", ana, Map.of("sideFields", Map.of(group, roles))), 200);
        assertThat(dressed.get("sides").get(0).get("fields")).hasSize(2);
        assertThat(send("PUT", coopSheet + "/fields", ana, Map.of("sideFields", Map.of(group,
                Map.of("inventado#" + player.get("Ana"), "x")))).statusCode()).isEqualTo(400);
        ok(send("POST", coopSheet + "/entries", ana, Map.of("values", List.of(Map.of("sideId", group, "won", true)))), 201);
        assertThat(send("POST", coopSheet + "/finish", ana, Map.of("winner", group)).statusCode()).isEqualTo(400);
        // Al juntar a Carlos con Dani, su papel se va con él, y en su ficha solo sale el suyo.
        ok(send("POST", base + "/players/" + player.get("Carlos") + "/merge", ana,
                Map.of("intoPlayerId", player.get("Dani"))), 200);
        JsonNode stats = ok(send("GET", base + "/players/" + player.get("Dani"), ana, null), 200).get("fieldStats");
        assertThat(stats).hasSize(1);
        assertThat(stats.get(0).get("value").asText()).isEqualTo("Científica");
    }

    @Test
    void aWriteWithAStaleVersionIsRejectedInsteadOfOverwritingTheOtherPhone() throws Exception {
        UserAccount ana = user("Ana");
        UserAccount bea = user("Bea");
        JsonNode league = ok(send("POST", "/api/board", ana, Map.of("creationKey", UUID.randomUUID(),
                "name", "Dos móviles", "players", List.of("Carlos", "Dani"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        ok(send("POST", "/api/groups/join", bea, Map.of("joinCode", league.get("joinCode").asText())), 200);
        Map<String, Long> player = new java.util.HashMap<>();
        ok(send("GET", base, ana, null), 200).get("players")
                .forEach(p -> player.put(p.get("name").asText(), p.get("id").asLong()));
        long mus = ok(send("POST", base + "/games", ana, Map.of("templateKey", "mus")), 201).get("id").asLong();
        JsonNode match = ok(send("POST", base + "/matches", ana, Map.of("gameId", mus, "sides", List.of(
                List.of(player.get("Ana"), player.get("Bea")), List.of(player.get("Carlos"), player.get("Dani"))))), 201);
        String sheet = base + "/matches/" + match.get("id").asLong();
        List<List<Long>> swapped = List.of(List.of(player.get("Ana"), player.get("Carlos")),
                List.of(player.get("Bea"), player.get("Dani")));
        int seen = match.get("version").asInt();

        // Los dos móviles tienen delante la misma hoja; Bea cambia las parejas primero.
        JsonNode regrouped = ok(send("PUT", sheet + "/sides", bea, Map.of("sides", swapped, "expectedVersion", seen)), 200);
        assertThat(regrouped.get("version").asInt()).isGreaterThan(seen);
        assertThat(send("PUT", sheet + "/sides", ana, Map.of("sides", swapped, "expectedVersion", seen)).statusCode())
                .isEqualTo(409);
        assertThat(send("PUT", sheet + "/fields", ana, Map.of("fields", Map.of(), "expectedVersion", seen)).statusCode())
                .isEqualTo(409);
        long us = regrouped.get("sides").get(0).get("id").asLong();
        long them = regrouped.get("sides").get(1).get("id").asLong();
        List<Map<String, Object>> hand = List.of(Map.of("sideId", us, "points", 5), Map.of("sideId", them, "points", 3));
        UUID attempt = UUID.randomUUID();
        var stale = send("POST", sheet + "/entries", ana, Map.of("clientRequestId", attempt, "expectedVersion", seen,
                "values", hand));
        assertThat(stale.statusCode()).isEqualTo(409);
        assertThat(json.readTree(stale.body()).toString()).contains("Alguien ha cambiado la partida a la vez");
        assertThat(ok(send("GET", sheet, ana, null), 200).get("entries")).isEmpty();

        // Con la hoja al día, cada escritura pasa y sube la versión.
        seen = regrouped.get("version").asInt();
        JsonNode noted = ok(send("POST", sheet + "/entries", ana, Map.of("clientRequestId", attempt,
                "expectedVersion", seen, "values", hand)), 201);
        assertThat(noted.get("entries")).hasSize(1);
        assertThat(noted.get("version").asInt()).isGreaterThan(seen);
        // El reintento del mismo apunte (se perdió la respuesta) no es un conflicto aunque traiga la versión vieja.
        JsonNode retried = ok(send("POST", sheet + "/entries", ana, Map.of("clientRequestId", attempt,
                "expectedVersion", seen, "values", hand)), 201);
        assertThat(retried.get("entries")).hasSize(1);

        assertThat(send("POST", sheet + "/finish", bea, Map.of("expectedVersion", seen)).statusCode()).isEqualTo(409);
        long entry = noted.get("entries").get(0).get("id").asLong();
        assertThat(send("DELETE", sheet + "/entries/" + entry + "?version=" + seen, bea, null).statusCode())
                .isEqualTo(409);
        // Una copia antigua de la aplicación, guardada en el móvil, aún escribe sin versión: se le deja.
        JsonNode old = ok(send("PUT", sheet + "/fields", bea, Map.of("fields", Map.of())), 200);
        JsonNode fields = ok(send("PUT", sheet + "/fields", bea, Map.of("fields", Map.of(),
                "expectedVersion", old.get("version").asInt())), 200);
        JsonNode finished = ok(send("POST", sheet + "/finish", bea,
                Map.of("expectedVersion", fields.get("version").asInt())), 200);
        assertThat(finished.get("status").asText()).isEqualTo("FINISHED");
    }

    @Test
    void factionsCanChangeAfterReopeningAndThePointsFollowThePeople() throws Exception {
        UserAccount ana = user("Ana");
        JsonNode league = ok(send("POST", "/api/board", ana, Map.of("creationKey", UUID.randomUUID(),
                "name", "Los lobos", "players", List.of("Bea", "Carlos", "Dani"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        Map<String, Long> player = new java.util.HashMap<>();
        ok(send("GET", base, ana, null), 200).get("players")
                .forEach(p -> player.put(p.get("name").asText(), p.get("id").asLong()));
        long wolves = ok(send("POST", base + "/games", ana, Map.of("templateKey", "hombres-lobo")), 201).get("id").asLong();
        JsonNode match = ok(send("POST", base + "/matches", ana, Map.of("gameId", wolves, "sides", List.of(
                List.of(player.get("Ana"), player.get("Bea")), List.of(player.get("Carlos"), player.get("Dani"))))), 201);
        String sheet = base + "/matches/" + match.get("id").asLong();
        long first = match.get("sides").get(0).get("id").asLong();
        long second = match.get("sides").get(1).get("id").asLong();
        ok(send("PUT", sheet + "/fields", ana, Map.of("sideFields", Map.of(String.valueOf(first), Map.of("rol", "Lobos")))), 200);
        List<Map<String, Object>> firstWins = List.of(Map.of("sideId", first, "won", true), Map.of("sideId", second, "won", false));
        assertThat(ok(send("POST", sheet + "/entries", ana, Map.of("values", firstWins)), 201).get("status").asText())
                .isEqualTo("FINISHED");
        List<List<Long>> real = List.of(List.of(player.get("Carlos")),
                List.of(player.get("Ana"), player.get("Bea"), player.get("Dani")));
        assertThat(send("PUT", sheet + "/sides", ana, Map.of("sides", real)).statusCode()).isEqualTo(409);

        ok(send("POST", sheet + "/reopen", ana, null), 200);
        // Con el resultado puesto, los bandos son los mismos: ninguno se queda vacío ni aparece otro.
        assertThat(send("PUT", sheet + "/sides", ana, Map.of("sides", List.of(List.of(),
                List.of(player.get("Ana"), player.get("Carlos"))))).statusCode()).isEqualTo(400);
        JsonNode changed = ok(send("PUT", sheet + "/sides", ana, Map.of("sides", real)), 200);
        assertThat(changed.get("entries")).hasSize(1);
        assertThat(changed.get("sides").get(0).get("id").asLong()).isEqualTo(first);
        assertThat(changed.get("sides").get(0).get("fields").get("rol").asText()).isEqualTo("Lobos");
        assertThat(changed.get("sides").get(0).get("playerIds")).hasSize(1);
        // Guardar los bandos vuelve a cerrar la partida: reabierta y sin cerrar no contaría para nadie.
        assertThat(changed.get("status").asText()).isEqualTo("FINISHED");

        JsonNode rows = ok(send("GET", base + "/standings?season=all", ana, null), 200).get("rows");
        Map<String, Integer> wins = new java.util.HashMap<>();
        rows.forEach(row -> wins.put(row.get("name").asText(), row.get("wins").asInt()));
        assertThat(wins).containsEntry("Carlos", 1).containsEntry("Ana", 0).containsEntry("Bea", 0).containsEntry("Dani", 0);
        int winner = 0;
        int best = 0;
        for (JsonNode row : rows) {
            if (row.get("name").asText().equals("Carlos")) winner = row.get("leaguePoints").asInt();
            else best = Math.max(best, row.get("leaguePoints").asInt());
        }
        assertThat(winner).isGreaterThan(best);
    }

    @Test
    void aLeagueTournamentPlaysEveryPairOnceWithOnlyTheChosenPlayers() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("creationKey", UUID.randomUUID(), "name", "Liguilla",
                "players", List.of("Bruno", "Cris", "Diego", "Elena"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> ids = new ArrayList<>();
        league.get("players").forEach(p -> ids.add(p.get("id").asLong()));
        java.util.Collections.sort(ids);
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        // La quedada estaba convocada y los cinco dijeron que sí, pero el torneo es de cuatro, elegidos sin orden.
        ok(send("POST", base + "/nights", owner, Map.of("playedOn", nightDay().toString())), 201);
        long nightId = nights.findByLeagueIdAndPlayedOn(league.get("id").asLong(), nightDay()).orElseThrow().getId();
        String answer = base + "/nights/" + nightId + "/answer";
        for (Long id : ids) ok(send("PUT", answer, owner, Map.of("playerId", id, "answer", "YES")), 200);
        ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE", "gameId", chess,
                "playerIds", List.of(ids.get(2), ids.get(0), ids.get(1), ids.get(3)))), 201);
        // Contestar a mitad de torneo no mete ni saca a nadie.
        ok(send("PUT", answer, owner, Map.of("playerId", ids.get(0), "answer", "NO")), 200);

        for (int round = 1; round <= 3; round++) {
            playRound(base, owner, nightId, true);
            if (round < 3) ok(send("POST", base + "/nights/" + nightId + "/tournament/next", owner, null), 200);
        }

        JsonNode done = ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200);
        assertThat(done.get("finished").asBoolean()).isTrue();
        assertThat(done.get("table")).hasSize(4);
        java.util.Set<String> pairs = new java.util.TreeSet<>();
        for (JsonNode match : done.get("matches")) {
            long a = match.get("sides").get(0).get("playerIds").get(0).asLong();
            long b = match.get("sides").get(1).get("playerIds").get(0).asLong();
            assertThat(List.of(a, b)).doesNotContain(ids.get(4));
            pairs.add(Math.min(a, b) + "-" + Math.max(a, b));
        }
        assertThat(done.get("matches")).hasSize(6);
        assertThat(pairs).hasSize(6);
    }

    @Test
    void whoYouAreIsAskedOnceAndNeverErasesAPlayerAddedByHand() throws Exception {
        UserAccount admin = user("Admin");
        UserAccount bea = user("Beatriz");
        UserAccount fresh = user("Nueva");
        JsonNode league = ok(send("POST", "/api/board", admin, Map.of("name", "Antes de jugar",
                "players", List.of("Bea", "Leo"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        assertThat(league.get("canSayWho").asBoolean()).isFalse();
        Map<String, Long> ids = new java.util.HashMap<>();
        league.get("players").forEach(p -> ids.put(p.get("name").asText(), p.get("id").asLong()));
        for (UserAccount one : List.of(bea, fresh)) {
            ok(send("POST", "/api/groups/join", one, Map.of("joinCode", league.get("joinCode").asText())), 200);
            assertThat(ok(send("GET", base, one, null), 200).get("canSayWho").asBoolean()).isTrue();
        }

        // Dice que es Bea: el que se le creó al entrar sobra, y no se le vuelve a preguntar.
        JsonNode chosen = ok(send("PUT", base + "/me", bea, Map.of("playerId", ids.get("Bea"))), 200);
        assertThat(chosen.get("canSayWho").asBoolean()).isFalse();
        assertThat(chosen.get("players")).hasSize(4);
        // Aunque después diga que es Leo, Bea, apuntada a mano, sigue en la liga.
        JsonNode other = ok(send("PUT", base + "/me", bea, Map.of("playerId", ids.get("Leo"))), 200);
        assertThat(other.get("players")).extracting(p -> p.get("name").asText()).contains("Bea", "Leo");

        // «Soy nuevo» es elegir el propio.
        long mine = ok(send("GET", base, fresh, null), 200).get("myPlayerId").asLong();
        JsonNode stays = ok(send("PUT", base + "/me", fresh, Map.of("playerId", mine)), 200);
        assertThat(stays.get("canSayWho").asBoolean()).isFalse();
        assertThat(stays.get("myPlayerId").asLong()).isEqualTo(mine);
    }

    @Test
    void nobodyIsTheRivalOfTheirOwnMatch() throws Exception {
        UserAccount owner = user("Anfitrión");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Rivales", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        long mine = league.get("myPlayerId").asLong();
        long rival = 0;
        for (JsonNode one : league.get("players")) if (one.get("id").asLong() != mine) rival = one.get("id").asLong();
        ok(send("POST", base + "/matches", owner, Map.of("gameId", chess, "sides", List.of(List.of(mine), List.of(rival)))), 201);

        assertThat(send("PUT", base + "/me", owner, Map.of("playerId", rival)).statusCode()).isEqualTo(409);
        assertThat(ok(send("GET", base, owner, null), 200).get("myPlayerId").asLong()).isEqualTo(mine);
    }

    @Test
    void openingTheTableFromSeveralPhonesClosesYesterdaysEmptyMatchOnce() throws Exception {
        UserAccount owner = user("Anfitrión");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Ayer", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        List<List<Long>> sides = List.of(List.of(league.get("players").get(0).get("id").asLong()),
                List.of(league.get("players").get(1).get("id").asLong()));
        JsonNode match = ok(send("POST", base + "/matches", owner, Map.of("gameId", chess, "sides", sides)), 201);
        var night = nights.findById(match.get("nightId").asLong()).orElseThrow();
        night.setPlayedOn(night.getPlayedOn().minusDays(1));
        night.setClosedAt(java.time.Instant.now());
        nights.save(night);

        assertThat(atOnce(4, () -> send("GET", base, owner, null).statusCode())).containsOnly(200);

        assertThat(matches.existsById(match.get("id").asLong())).isFalse();
    }

    /** Una noche de ajedrez con una partida apuntada y otra sin apuntar nada. */
    private record ChessNight(String base, long id, long scored, long empty, Map<String, Object> newMatch) {
    }

    private ChessNight chessNight(UserAccount owner) throws Exception {
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Noche larga", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        // A puntos por rondas, para que apuntar no termine la partida.
        long game = ok(send("POST", base + "/games", owner, Map.of("name", "Cartas", "sheet", "ROUND_POINTS")), 201)
                .get("id").asLong();
        List<List<Long>> sides = List.of(List.of(league.get("players").get(0).get("id").asLong()),
                List.of(league.get("players").get(1).get("id").asLong()));
        Map<String, Object> newMatch = Map.of("gameId", game, "sides", sides);
        JsonNode scored = ok(send("POST", base + "/matches", owner, newMatch), 201);
        ok(send("POST", base + "/matches/" + scored.get("id").asLong() + "/entries", owner, Map.of("values", List.of(
                Map.of("sideId", scored.get("sides").get(0).get("id").asLong(), "points", 9),
                Map.of("sideId", scored.get("sides").get(1).get("id").asLong(), "points", 4)))), 201);
        long empty = ok(send("POST", base + "/matches", owner, newMatch), 201).get("id").asLong();
        return new ChessNight(base, scored.get("nightId").asLong(), scored.get("id").asLong(), empty, newMatch);
    }

    @Test
    void endingTheNightLeavesTheTournamentForAnotherDay() throws Exception {
        UserAccount owner = user("Torneo a medias");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "A medias", "players", List.of("Bruno", "Cris"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        List<Long> players = new ArrayList<>();
        league.get("players").forEach(player -> players.add(player.get("id").asLong()));
        JsonNode cup = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE", "gameId", chess,
                "playerIds", players)), 201);
        long nightId = cup.get("nightId").asLong();

        JsonNode closed = ok(send("POST", base + "/nights/" + nightId + "/close", owner, null), 200);
        assertThat(closed.get("playing")).hasSize(1);
        assertThat(closed.get("openTournaments")).hasSize(1);
        assertThat(closed.get("openTournaments").get(0).get("nightId").asLong()).isEqualTo(nightId);
        playRound(base, owner, nightId, true);
        assertThat(ok(send("GET", base, owner, null), 200).get("tonight").get("closed").asBoolean()).isTrue();
    }

    /** Como si la noche hubiera empezado ayer y nadie apuntara desde hace esas horas. */
    private void idleSinceYesterday(long nightId, int hours) {
        var night = nights.findById(nightId).orElseThrow();
        night.setPlayedOn(night.getPlayedOn().minusDays(1));
        night.setActiveAt(java.time.Instant.now().minus(java.time.Duration.ofHours(hours)));
        nights.save(night);
    }

    @Test
    void theNightGoesOnAfterDawnUntilSomeoneEndsIt() throws Exception {
        UserAccount owner = user("Trasnocha");
        UserAccount outsider = user("De fuera");
        ChessNight chess = chessNight(owner);
        idleSinceYesterday(chess.id(), 5);

        JsonNode dawn = ok(send("GET", chess.base(), owner, null), 200);
        assertThat(dawn.get("tonight").get("id").asLong()).isEqualTo(chess.id());
        assertThat(dawn.get("tonight").get("closed").asBoolean()).isFalse();
        assertThat(dawn.get("playing")).hasSize(2);
        assertThat(ok(send("POST", chess.base() + "/matches", owner, chess.newMatch()), 201).get("nightId").asLong())
                .isEqualTo(chess.id());

        String close = chess.base() + "/nights/" + chess.id() + "/close";
        assertThat(send("POST", close, outsider, null).statusCode()).isEqualTo(404);
        JsonNode closed = ok(send("POST", close, owner, null), 200);
        assertThat(closed.get("playing")).isEmpty();
        assertThat(closed.get("tonight").isNull()).isTrue();
        assertThat(matches.findById(chess.scored()).orElseThrow().isPlaying()).isFalse();
        assertThat(matches.existsById(chess.empty())).isFalse();
        ok(send("POST", close, owner, null), 200);

        // La siguiente partida ya es de otra noche.
        assertThat(ok(send("POST", chess.base() + "/matches", owner, chess.newMatch()), 201).get("nightId").asLong())
                .isNotEqualTo(chess.id());
    }

    @Test
    void anotherMatchTheSameDayReopensTheNight() throws Exception {
        UserAccount owner = user("Una más");
        ChessNight chess = chessNight(owner);
        JsonNode closed = ok(send("POST", chess.base() + "/nights/" + chess.id() + "/close", owner, null), 200);
        assertThat(closed.get("tonight").get("closed").asBoolean()).isTrue();
        assertThat(closed.get("tonight").get("matches")).hasSize(1);

        // Corregir una partida no la vuelve a abrir; empezar otra, sí.
        ok(send("POST", chess.base() + "/matches/" + chess.scored() + "/reopen", owner, null), 200);
        assertThat(ok(send("GET", chess.base(), owner, null), 200).get("tonight").get("closed").asBoolean()).isTrue();
        assertThat(ok(send("POST", chess.base() + "/matches", owner, chess.newMatch()), 201).get("nightId").asLong())
                .isEqualTo(chess.id());
        assertThat(ok(send("GET", chess.base(), owner, null), 200).get("tonight").get("closed").asBoolean()).isFalse();
    }

    @Test
    void afterSixIdleHoursItAsksOnceAndANewMatchOpensAnotherNight() throws Exception {
        UserAccount owner = user("Se durmió");
        ChessNight chess = chessNight(owner);
        java.time.Instant now = java.time.Instant.now();
        assertThat(nights.findIdleToAsk(now.minusSeconds(12 * 3600), now.minusSeconds(6 * 3600))).doesNotContain(chess.id());
        idleSinceYesterday(chess.id(), 7);
        assertThat(nights.findIdleToAsk(now.minusSeconds(12 * 3600), now.minusSeconds(6 * 3600))).contains(chess.id());
        assertThat(nights.findUserIdsWhoPlayed(chess.id())).containsExactly(owner.getId());

        boardNights.ask(chess.id());
        assertThat(ok(send("GET", chess.base(), owner, null), 200).get("tonight").get("asked").asBoolean()).isTrue();
        assertThat(nights.findIdleToAsk(now.minusSeconds(12 * 3600), now.minusSeconds(6 * 3600))).doesNotContain(chess.id());

        JsonNode goOn = ok(send("POST", chess.base() + "/nights/" + chess.id() + "/continue", owner, null), 200);
        assertThat(goOn.get("tonight").get("asked").asBoolean()).isFalse();
        assertThat(nights.findById(chess.id()).orElseThrow().getActiveAt()).isAfter(now.minusSeconds(60));

        var night = nights.findById(chess.id()).orElseThrow();
        night.setActiveAt(now.minusSeconds(7 * 3600));
        nights.save(night);
        assertThat(ok(send("POST", chess.base() + "/matches", owner, chess.newMatch()), 201).get("nightId").asLong())
                .isNotEqualTo(chess.id());
        assertThat(nights.findById(chess.id()).orElseThrow().getClosedAt()).isNotNull();
        assertThat(matches.findById(chess.scored()).orElseThrow().isPlaying()).isFalse();
    }

    @Test
    void anIdleNightNobodyAnswersEndsByItself() throws Exception {
        UserAccount owner = user("No contesta");
        ChessNight chess = chessNight(owner);
        boardNights.closeIdle(chess.id());
        assertThat(nights.findById(chess.id()).orElseThrow().getClosedAt()).isNull();

        idleSinceYesterday(chess.id(), 13);
        assertThat(nights.findIdleToClose(java.time.Instant.now().minusSeconds(12 * 3600))).contains(chess.id());
        boardNights.closeIdle(chess.id());
        assertThat(nights.findById(chess.id()).orElseThrow().getClosedAt()).isNotNull();
        assertThat(matches.findById(chess.scored()).orElseThrow().isPlaying()).isFalse();
        assertThat(ok(send("GET", chess.base(), owner, null), 200).get("tonight").isNull()).isTrue();
    }

    @Test
    void aTournamentCanContinueTheNextDay() throws Exception {
        UserAccount owner = user("Anfitrión");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Dos noches", "players", List.of("Bruno", "Cris"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        List<Long> players = new ArrayList<>();
        league.get("players").forEach(player -> players.add(player.get("id").asLong()));
        long nightId = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE", "gameId", chess,
                "playerIds", players)), 201).get("nightId").asLong();
        var night = nights.findById(nightId).orElseThrow();
        night.setPlayedOn(night.getPlayedOn().minusDays(1));
        night.setClosedAt(java.time.Instant.now());
        nights.save(night);

        ok(send("GET", base, owner, null), 200);
        JsonNode next = ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200);
        assertThat(next.get("matches")).hasSize(1);
        assertThat(next.get("roundOpen").asBoolean()).isTrue();

        // Mientras siga sin acabar, la portada lo enseña y ni su juego ni sus jugadores se tocan.
        JsonNode open = ok(send("GET", base, owner, null), 200).get("openTournaments");
        assertThat(open).hasSize(1);
        assertThat(open.get(0).get("nightId").asLong()).isEqualTo(nightId);
        assertThat(open.get(0).get("gameName").asText()).isEqualTo("Ajedrez");
        assertThat(send("DELETE", base + "/games/" + chess, owner, null).statusCode()).isEqualTo(409);
        assertThat(send("PUT", base + "/games/" + chess, owner, Map.of("sheet", "COOP")).statusCode()).isEqualTo(409);
        ok(send("PUT", base + "/games/" + chess, owner, Map.of("name", "Ajedrez rápido")), 200);
        for (long[] pair : new long[][]{{0, 1}, {0, 2}, {1, 2}}) {
            HttpResponse<String> merge = send("POST", base + "/players/" + players.get((int) pair[0]) + "/merge", owner,
                    Map.of("intoPlayerId", players.get((int) pair[1])));
            assertThat(merge.statusCode()).as(merge.body()).isEqualTo(409);
        }
        // Tampoco se quita a quien descansa esta ronda, aunque no tenga partidas.
        java.util.Set<Long> playing = new java.util.HashSet<>();
        next.get("matches").get(0).get("sides").forEach(side -> playing.add(side.get("playerIds").get(0).asLong()));
        List<Long> guests = new ArrayList<>(players.subList(1, 3));
        for (long guest : guests) {
            HttpResponse<String> removed = send("DELETE", base + "/players/" + guest, owner, null);
            assertThat(removed.statusCode()).isEqualTo(409);
            if (!playing.contains(guest)) assertThat(removed.body()).contains("torneo sin acabar");
        }

        // Abandonado más de una semana, se cierra solo como las demás partidas.
        night = nights.findById(nightId).orElseThrow();
        night.setPlayedOn(night.getPlayedOn().minusDays(8));
        night.setClosedAt(java.time.Instant.now());
        nights.save(night);
        ok(send("GET", base, owner, null), 200);
        assertThat(matches.findByNightIdOrderByIdAsc(nightId)).isEmpty();
        assertThat(ok(send("GET", base, owner, null), 200).get("openTournaments")).isEmpty();
        ok(send("DELETE", base + "/games/" + chess, owner, null), 200);
    }

    @Test
    void aTiedKnockoutFromAnotherDayIsReopenedByWhoPlaysIt() throws Exception {
        UserAccount owner = user("Organizadora");
        UserAccount player = user("Juega");
        UserAccount watcher = user("Mira");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Final empatada", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        for (UserAccount member : List.of(player, watcher)) {
            ok(send("POST", "/api/groups/join", member, Map.of("joinCode", league.get("joinCode").asText())), 200);
        }
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        long away = ok(send("GET", base, watcher, null), 200).get("myPlayerId").asLong();
        List<Long> players = new ArrayList<>();
        ok(send("GET", base, owner, null), 200).get("players").forEach(one -> players.add(one.get("id").asLong()));
        players.remove(away);
        long nightId = ok(send("POST", base + "/tournaments", owner, Map.of("format", "KNOCKOUT", "gameId", chess,
                "playerIds", players)), 201).get("nightId").asLong();
        playRound(base, owner, nightId, false);
        var night = nights.findById(nightId).orElseThrow();
        night.setPlayedOn(night.getPlayedOn().minusDays(1));
        night.setClosedAt(java.time.Instant.now());
        nights.save(night);

        String match = base + "/matches/" + ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200)
                .get("matches").get(0).get("id").asLong();
        assertThat(ok(send("GET", match, watcher, null), 200).get("canReopen").asBoolean()).isFalse();
        assertThat(send("POST", match + "/reopen", watcher, null).statusCode()).isEqualTo(403);
        assertThat(ok(send("GET", match, player, null), 200).get("canReopen").asBoolean()).isTrue();
        assertThat(ok(send("POST", match + "/reopen", player, null), 200).get("status").asText()).isEqualTo("PLAYING");
    }

    @Test
    void claimingAnotherPlayerKeepsTheSeatInAnOpenTournament() throws Exception {
        UserAccount owner = user("Descansa");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Soy otro", "players", List.of("Bruno", "Cris"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        List<Long> players = new ArrayList<>();
        league.get("players").forEach(player -> players.add(player.get("id").asLong()));
        long mine = league.get("myPlayerId").asLong();
        JsonNode started = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE", "gameId", chess,
                "playerIds", players)), 201);
        String tournament = base + "/nights/" + started.get("nightId").asLong() + "/tournament";
        started.get("matches").get(0).get("sides").forEach(side ->
                assertThat(side.get("playerIds").get(0).asLong()).isNotEqualTo(mine));

        // Quien ya juega el torneo no puede ser también el que descansa.
        long rival = players.stream().filter(one -> one != mine).findFirst().orElseThrow();
        assertThat(send("PUT", base + "/me", owner, Map.of("playerId", rival)).statusCode()).isEqualTo(409);
        assertThat(ok(send("GET", base, owner, null), 200).get("myPlayerId").asLong()).isEqualTo(mine);

        long other = 0;
        for (JsonNode one : ok(send("POST", base + "/players", owner, Map.of("name", "Dana")), 201).get("players")) {
            if ("Dana".equals(one.get("name").asText())) other = one.get("id").asLong();
        }
        ok(send("PUT", base + "/me", owner, Map.of("playerId", other)), 200);
        java.util.Set<Long> seats = new java.util.HashSet<>();
        ok(send("GET", tournament, owner, null), 200).get("table").forEach(row -> seats.add(row.get("playerId").asLong()));
        java.util.Set<Long> expected = new java.util.HashSet<>(players);
        expected.remove(mine);
        expected.add(other);
        assertThat(seats).isEqualTo(expected);

        // Y con el jugador nuevo en su sitio, cada pareja se cruza una sola vez.
        for (int round = 1; round <= 3; round++) {
            playRound(base, owner, started.get("nightId").asLong(), true);
            if (round < 3) ok(send("POST", tournament + "/next", owner, null), 200);
        }
        JsonNode done = ok(send("GET", tournament, owner, null), 200);
        assertThat(done.get("finished").asBoolean()).isTrue();
        java.util.Set<java.util.Set<Long>> pairs = new java.util.HashSet<>();
        done.get("matches").forEach(match -> pairs.add(java.util.Set.of(
                match.get("sides").get(0).get("playerIds").get(0).asLong(),
                match.get("sides").get(1).get("playerIds").get(0).asLong())));
        assertThat(pairs).hasSize(3);
    }

    @Test
    void aWrongWinnerFromAnotherDayIsCorrectedByWhoPlaysTheOpenTournament() throws Exception {
        UserAccount owner = user("Organizadora");
        UserAccount player = user("Juega");
        UserAccount watcher = user("Mira");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Ganador mal", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        for (UserAccount member : List.of(player, watcher)) {
            ok(send("POST", "/api/groups/join", member, Map.of("joinCode", league.get("joinCode").asText())), 200);
        }
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        long away = ok(send("GET", base, watcher, null), 200).get("myPlayerId").asLong();
        List<Long> players = new ArrayList<>();
        ok(send("GET", base, owner, null), 200).get("players").forEach(one -> players.add(one.get("id").asLong()));
        players.remove(away);
        long nightId = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE", "gameId", chess,
                "playerIds", players)), 201).get("nightId").asLong();
        String tournament = base + "/nights/" + nightId + "/tournament";
        playRound(base, owner, nightId, true);
        moveNight(nightId, 1);

        String first = base + "/matches/" + ok(send("GET", tournament, owner, null), 200).get("matches").get(0).get("id").asLong();
        assertThat(ok(send("GET", first, watcher, null), 200).get("canReopen").asBoolean()).isFalse();
        assertThat(send("POST", first + "/reopen", watcher, null).statusCode()).isEqualTo(403);
        assertThat(ok(send("GET", first, player, null), 200).get("canReopen").asBoolean()).isTrue();
        assertThat(ok(send("POST", first + "/reopen", player, null), 200).get("status").asText()).isEqualTo("PLAYING");
        ok(send("POST", first + "/finish", player, null), 200);

        // Pasada la semana, solo quien administra.
        moveNight(nightId, 7);
        assertThat(ok(send("GET", first, player, null), 200).get("canReopen").asBoolean()).isFalse();
        moveNight(nightId, -7);

        // Con la ronda siguiente emparejada, la anterior ya no.
        ok(send("POST", tournament + "/next", owner, null), 200);
        assertThat(ok(send("GET", first, player, null), 200).get("canReopen").asBoolean()).isFalse();
        assertThat(send("POST", first + "/reopen", player, null).statusCode()).isEqualTo(403);

        // Y con el torneo terminado, tampoco la última.
        playRound(base, owner, nightId, true);
        ok(send("POST", tournament + "/next", owner, null), 200);
        playRound(base, owner, nightId, true);
        JsonNode done = ok(send("GET", tournament, owner, null), 200);
        assertThat(done.get("finished").asBoolean()).isTrue();
        for (JsonNode match : done.get("matches")) {
            assertThat(ok(send("GET", base + "/matches/" + match.get("id").asLong(), player, null), 200)
                    .get("canReopen").asBoolean()).isFalse();
        }
    }

    /** Lleva la quedada unos días atrás, como si el torneo siguiera otro día. */
    private void moveNight(long nightId, int daysBack) {
        var night = nights.findById(nightId).orElseThrow();
        night.setPlayedOn(night.getPlayedOn().minusDays(daysBack));
        night.setClosedAt(java.time.Instant.now());
        nights.save(night);
    }

    @Test
    void aReopenedOldMatchHasSomeHoursToBeCorrected() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Corregir", "players", List.of("Bruno", "Cris"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        List<Long> players = new ArrayList<>();
        league.get("players").forEach(player -> players.add(player.get("id").asLong()));
        JsonNode tournament = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE", "gameId", chess,
                "playerIds", players)), 201);
        JsonNode loose = ok(send("POST", base + "/matches", owner, Map.of("gameId", chess, "sides",
                List.of(List.of(players.get(0)), List.of(players.get(1))))), 201);
        long nightId = tournament.get("nightId").asLong();
        List<Long> ids = List.of(tournament.get("matches").get(0).get("id").asLong(), loose.get("id").asLong());
        for (long id : ids) {
            JsonNode sides = ok(send("GET", base + "/matches/" + id, owner, null), 200).get("sides");
            ok(send("POST", base + "/matches/" + id + "/entries", owner, Map.of("values", List.of(
                    Map.of("sideId", sides.get(0).get("id").asLong(), "won", true),
                    Map.of("sideId", sides.get(1).get("id").asLong(), "won", false)))), 201);
            ok(send("POST", base + "/matches/" + id + "/finish", owner, null), 200);
        }
        var night = nights.findById(nightId).orElseThrow();
        night.setPlayedOn(night.getPlayedOn().minusDays(9));
        night.setClosedAt(java.time.Instant.now());
        nights.save(night);

        for (long id : ids) {
            JsonNode reopened = ok(send("POST", base + "/matches/" + id + "/reopen", owner, null), 200);
            assertThat(reopened.get("finishedAt").isNull()).isTrue();
        }
        ok(send("GET", base, owner, null), 200);
        for (long id : ids) assertThat(matches.findById(id).orElseThrow().isPlaying()).isTrue();

        // Corregida y terminada, su hora de fin es la de ahora y vuelve a contar.
        long corrected = ids.get(1);
        ok(send("POST", base + "/matches/" + corrected + "/finish", owner, null), 200);
        assertThat(matches.findById(corrected).orElseThrow().isPlaying()).isFalse();

        // La que se deja abierta se cierra sola pasadas unas horas, con lo apuntado.
        var forgotten = matches.findById(ids.get(0)).orElseThrow();
        forgotten.setFinishedAt(forgotten.getFinishedAt().minus(java.time.Duration.ofHours(7)));
        matches.save(forgotten);
        ok(send("GET", base, owner, null), 200);
        JsonNode closed = ok(send("GET", base + "/matches/" + ids.get(0), owner, null), 200);
        assertThat(closed.get("status").asText()).isEqualTo("FINISHED");
        assertThat(closed.get("sides").get(0).get("placement").asInt()).isEqualTo(1);
    }

    @Test
    void repeatingTheSameNewMatchGivesOneAndTwoDifferentOnesDoNotShareNumber() throws Exception {
        UserAccount owner = user("Anfitrión");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Doble toque", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        List<List<Long>> sides = List.of(List.of(league.get("players").get(0).get("id").asLong()),
                List.of(league.get("players").get(1).get("id").asLong()));
        Map<String, Object> once = Map.of("gameId", chess, "sides", sides, "clientRequestId", UUID.randomUUID());

        // Es la primera partida del día: también compiten por crear la quedada.
        assertThat(atOnce(4, () -> send("POST", base + "/matches", owner, once).statusCode())).containsOnly(201);
        assertThat(ok(send("GET", base, owner, null), 200).get("playing")).hasSize(1);

        assertThat(atOnce(4, () -> send("POST", base + "/matches", owner, Map.of("gameId", chess, "sides", sides))
                .statusCode())).containsOnly(201);
        List<Integer> numbers = new ArrayList<>();
        ok(send("GET", base, owner, null), 200).get("playing").forEach(row -> numbers.add(row.get("number").asInt()));
        assertThat(numbers).containsExactlyInAnyOrder(1, 2, 3, 4, 5);
    }

    @Test
    void repeatingARematchWithTheSameKeyGivesOneMatch() throws Exception {
        UserAccount owner = user("Anfitrión");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Revancha", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        long first = ok(send("POST", base + "/matches", owner, Map.of("gameId", chess, "sides", List.of(
                List.of(league.get("players").get(0).get("id").asLong()),
                List.of(league.get("players").get(1).get("id").asLong())))), 201).get("id").asLong();
        String path = base + "/matches/" + first + "/rematch";
        Map<String, Object> key = Map.of("clientRequestId", UUID.randomUUID());

        assertThat(new java.util.HashSet<>(atOnce(4, () -> ok(send("POST", path, owner, key), 201).get("id").asLong())))
                .hasSize(1).doesNotContain(first);
        // Sin clave (una aplicación de antes), cada petición es otra partida.
        ok(send("POST", path, owner, null), 201);
        assertThat(ok(send("GET", base, owner, null), 200).get("playing")).hasSize(3);
    }

    @Test
    void aFifteenPlayerLeagueTournamentGoesPastTheNightLimit() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Liguilla larga", "players",
                java.util.stream.IntStream.rangeClosed(1, 14).mapToObj(i -> "J" + i).toList())), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> ids = new ArrayList<>();
        league.get("players").forEach(p -> ids.add(p.get("id").asLong()));
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        long nightId = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE", "gameId", chess,
                "playerIds", ids)), 201).get("nightId").asLong();
        for (int round = 1; round < 15; round++) {
            matches.findByNightIdOrderByIdAsc(nightId).stream().filter(app.porrapp.model.BoardMatch::isPlaying)
                    .forEach(match -> {
                        match.setStatus("FINISHED");
                        matches.save(match);
                    });
            ok(send("POST", base + "/nights/" + nightId + "/tournament/next", owner, null), 200);
        }
        assertThat(matches.findByNightIdOrderByIdAsc(nightId)).hasSize(105);
        // Y queda sitio para una partida suelta esa misma noche.
        ok(send("POST", base + "/matches", owner, Map.of("gameId", chess, "sides", List.of(
                List.of(ids.get(0)), List.of(ids.get(1))))), 201);
    }

    @Test
    void finishingWithAnEmptyLeaguePointIsRejected() throws Exception {
        UserAccount owner = user("Anfitrión");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "A mano", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long game = ok(send("POST", base + "/games", owner, Map.of("name", "A mano", "sheet", "FINAL",
                "rules", Map.of("leagueSystem", "MANUAL"))), 201).get("id").asLong();
        JsonNode match = ok(send("POST", base + "/matches", owner, Map.of("gameId", game, "sides", List.of(
                List.of(league.get("players").get(0).get("id").asLong()),
                List.of(league.get("players").get(1).get("id").asLong())))), 201);
        String path = base + "/matches/" + match.get("id").asLong();
        long a = match.get("sides").get(0).get("id").asLong();
        long b = match.get("sides").get(1).get("id").asLong();
        ok(send("POST", path + "/entries", owner, Map.of("values", List.of(
                Map.of("sideId", a, "points", 5), Map.of("sideId", b, "points", 3)))), 201);
        Map<String, Object> points = new java.util.HashMap<>();
        points.put(String.valueOf(a), 5);
        points.put(String.valueOf(b), null);
        assertThat(send("POST", path + "/finish", owner, Map.of("points", points)).statusCode()).isEqualTo(400);
        points.put(String.valueOf(b), 0);
        ok(send("POST", path + "/finish", owner, Map.of("points", points)), 200);

        // Al reabrir, el reparto anterior sigue a la vista para corregirlo, pero no cuenta hasta repartir otra vez.
        JsonNode reopened = ok(send("POST", path + "/reopen", owner, null), 200);
        assertThat(reopened.get("status").asText()).isEqualTo("PLAYING");
        assertThat(reopened.get("sides").get(0).get("leaguePoints").asInt(-1)).isEqualTo(5);
        assertThat(reopened.get("sides").get(1).get("leaguePoints").asInt(-1)).isZero();
        assertThat(ok(send("GET", base + "/standings", owner, null), 200).get("rows")).allSatisfy(row ->
                assertThat(row.get("leaguePoints").asInt()).isZero());
        ok(send("POST", path + "/finish", owner, Map.of("points", Map.of(a, 2, b, 7))), 200);
        assertThat(ok(send("GET", path, owner, null), 200).get("sides").get(1).get("leaguePoints").asInt()).isEqualTo(7);
    }

    @Test
    void pointsGivenByHandSurviveAReopenedMatchThatClosesByItself() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "A mano y sola", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        long game = ok(send("POST", base + "/games", owner, Map.of("name", "A mano", "sheet", "FINAL",
                "rules", Map.of("leagueSystem", "MANUAL"))), 201).get("id").asLong();
        JsonNode match = ok(send("POST", base + "/matches", owner, Map.of("gameId", game, "sides", List.of(
                List.of(league.get("players").get(0).get("id").asLong()),
                List.of(league.get("players").get(1).get("id").asLong())))), 201);
        String path = base + "/matches/" + match.get("id").asLong();
        long a = match.get("sides").get(0).get("id").asLong();
        long b = match.get("sides").get(1).get("id").asLong();
        ok(send("POST", path + "/entries", owner, Map.of("values", List.of(
                Map.of("sideId", a, "points", 5), Map.of("sideId", b, "points", 3)))), 201);
        ok(send("POST", path + "/finish", owner, Map.of("points", Map.of(a, 7, b, 2))), 200);

        // Fijar los puestos a mano no borra el reparto.
        JsonNode placed = ok(send("POST", path + "/finish", owner, Map.of("placements", Map.of(a, 2, b, 1))), 200);
        assertThat(placed.get("sides").get(0).get("leaguePoints").asInt()).isEqualTo(7);

        // Reabierta otro día y olvidada, se cierra sola con el reparto que ya tenía.
        moveNight(match.get("nightId").asLong(), 3);
        ok(send("POST", path + "/reopen", owner, null), 200);
        var forgotten = matches.findById(match.get("id").asLong()).orElseThrow();
        forgotten.setFinishedAt(forgotten.getFinishedAt().minus(java.time.Duration.ofHours(7)));
        matches.save(forgotten);
        ok(send("GET", base, owner, null), 200);
        JsonNode closed = ok(send("GET", path, owner, null), 200);
        assertThat(closed.get("status").asText()).isEqualTo("FINISHED");
        assertThat(closed.get("sides").get(0).get("leaguePoints").asInt()).isEqualTo(7);
        assertThat(closed.get("sides").get(1).get("leaguePoints").asInt()).isEqualTo(2);
    }

    @Test
    void deletingAGameTakesItsFinishedTournamentsWithIt() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Sin fantasmas", "players", List.of("Bruno", "Cris"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> players = new ArrayList<>();
        league.get("players").forEach(player -> players.add(player.get("id").asLong()));
        long chess = ok(send("POST", base + "/games", owner, Map.of("templateKey", "ajedrez")), 201).get("id").asLong();
        long nightId = ok(send("POST", base + "/tournaments", owner, Map.of("format", "LEAGUE", "gameId", chess,
                "playerIds", players)), 201).get("nightId").asLong();
        String tournament = base + "/nights/" + nightId + "/tournament";
        for (int round = 1; round <= 3; round++) {
            playRound(base, owner, nightId, true);
            if (round < 3) ok(send("POST", tournament + "/next", owner, null), 200);
        }
        assertThat(ok(send("GET", tournament, owner, null), 200).get("finished").asBoolean()).isTrue();

        JsonNode after = ok(send("DELETE", base + "/games/" + chess, owner, null), 200);
        assertThat(after.get("tonight").get("format").isNull()).isTrue();
        assertThat(send("GET", tournament, owner, null).statusCode()).isEqualTo(404);
        // Ni sale como torneo a medias al día siguiente ni ata a sus jugadores.
        moveNight(nightId, 1);
        assertThat(ok(send("GET", base, owner, null), 200).get("openTournaments")).isEmpty();
        ok(send("DELETE", base + "/players/" + players.get(2), owner, null), 200);
    }

    @Test
    void theScoreDifferenceFavoursWhoWinsAlsoWhereTheLowestTotalWins() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Diferencias", "players", List.of("Bruno", "Cris"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> players = new ArrayList<>();
        league.get("players").forEach(player -> players.add(player.get("id").asLong()));
        int daysBack = 0;
        for (String sheet : List.of("ROUND_WINS", "SETS", "WINNER", "VERSUS", "FINAL", "ROUND_POINTS")) {
            boolean byWins = List.of("ROUND_WINS", "SETS", "WINNER").contains(sheet);
            long game = ok(send("POST", base + "/games", owner, Map.of("name", sheet, "sheet", sheet,
                    "rules", Map.of("direction", "LOW"))), 201).get("id").asLong();
            JsonNode tournament = ok(send("POST", base + "/tournaments", owner, Map.of("format", "SWISS", "gameId", game,
                    "playerIds", players)), 201);
            JsonNode sides = tournament.get("matches").get(0).get("sides");
            String path = base + "/matches/" + tournament.get("matches").get(0).get("id").asLong();
            Map<String, Object> win = Map.of("sideId", sides.get(0).get("id").asLong(), "won", byWins, "points", byWins ? 0 : 2);
            Map<String, Object> loss = Map.of("sideId", sides.get(1).get("id").asLong(), "won", false, "points", byWins ? 0 : 9);
            ok(send("POST", path + "/entries", owner, Map.of("values", List.of(win, loss))), 201);
            ok(send("POST", path + "/finish", owner, null), 200);
            long nightId = tournament.get("nightId").asLong();
            long winner = sides.get(0).get("playerIds").get(0).asLong();
            ok(send("GET", base + "/nights/" + nightId + "/tournament", owner, null), 200).get("table").forEach(row -> {
                if (row.get("playerId").asLong() == winner) assertThat(row.get("scoreDiff").asLong()).as(sheet).isPositive();
            });
            moveNight(nightId, 20 + daysBack++);
        }
    }

    /**
     * Partidas al azar de todas las hojas y repartos, con reintentos, reaperturas y borrados, en varias noches y dos
     * temporadas: el ranking es siempre la suma de lo que dice cada partida terminada.
     */
    @Test
    void theRankingIsTheSumOfItsFinishedMatches() throws Exception {
        java.util.Random random = new java.util.Random(20261224);
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Al azar", "players",
                List.of("Bruno", "Cris", "Dani", "Eva"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> players = new ArrayList<>();
        league.get("players").forEach(player -> players.add(player.get("id").asLong()));
        List<Map<String, Object>> kinds = List.of(
                Map.of("sheet", "WINNER", "rules", Map.of("teams", "FACTIONS")),
                Map.of("sheet", "ROUND_WINS", "rules", Map.of("target", 3, "leaguePoints", List.of(5, 3, 2, 1))),
                Map.of("sheet", "ROUND_POINTS", "rules", Map.of("direction", "LOW", "target", 25, "atTarget", "OUT")),
                Map.of("sheet", "ROUND_POINTS", "rules", Map.of("mode", "ELIMINATION", "leagueSystem", "SIZE")),
                Map.of("sheet", "ROUND_POINTS", "rules", Map.of("mode", "COUNTDOWN", "start", 20, "target", 20, "atTarget", "WIN")),
                Map.of("sheet", "SETS", "rules", Map.of("target", 2, "setPoints", 12, "teams", "TEAMS")),
                Map.of("sheet", "FINAL", "rules", Map.of("leagueSystem", "GAME", "weight", 2)),
                Map.of("sheet", "FINAL", "rules", Map.of("mode", "CHIPS", "leagueSystem", "GAME")),
                Map.of("sheet", "FINAL", "rules", Map.of("mode", "TIME", "direction", "LOW", "attendancePoint", true)),
                Map.of("sheet", "VERSUS", "rules", Map.of("drawPoints", 2)),
                Map.of("sheet", "VERSUS", "rules", Map.of("target", 2)),
                Map.of("sheet", "COOP", "rules", Map.of()),
                Map.of("sheet", "ROUND_POINTS", "rules", Map.of("leagueSystem", "MANUAL")));
        List<Long> games = new ArrayList<>();
        for (Map<String, Object> kind : kinds) {
            Map<String, Object> request = new java.util.HashMap<>(kind);
            request.put("name", "Juego " + games.size());
            games.add(ok(send("POST", base + "/games", owner, request), 201).get("id").asLong());
        }
        List<RandomMatch> played = new ArrayList<>();
        for (int night = 0; night < 7; night++) {
            long nightId = 0;
            java.time.LocalDate day = nightDay().minusDays(1 + night * 60L);
            for (int number = 0; number < 5; number++) {
                int kind = (night * 5 + number) % kinds.size();
                String sheet = (String) kinds.get(kind).get("sheet");
                List<Long> shuffled = new ArrayList<>(players);
                java.util.Collections.shuffle(shuffled, random);
                boolean two = "VERSUS".equals(sheet) || "SETS".equals(sheet) || "WINNER".equals(sheet);
                List<List<Long>> sides = two ? List.of(shuffled.subList(0, 2), shuffled.subList(2, 4))
                        : shuffled.subList(0, 1 + random.nextInt(5)).stream().map(List::of).toList();
                if (!two && sides.size() == 1 && !List.of("FINAL", "ROUND_POINTS", "COOP").contains(sheet)) {
                    sides = List.of(List.of(shuffled.get(0)), List.of(shuffled.get(1)));
                }
                Map<String, Object> request = Map.of("gameId", games.get(kind), "sides", sides, "clientRequestId", UUID.randomUUID());
                JsonNode match = ok(send("POST", base + "/matches", owner, request), 201);
                assertThat(ok(send("POST", base + "/matches", owner, request), 201).get("id")).isEqualTo(match.get("id"));
                nightId = match.get("nightId").asLong();
                String path = base + "/matches/" + match.get("id").asLong();
                boolean single = List.of("WINNER", "FINAL", "COOP").contains(sheet) || kind == 9;
                for (int entry = single ? 1 : 1 + random.nextInt(4); entry > 0; entry--) {
                    int winner = random.nextInt(match.get("sides").size());
                    List<Map<String, Object>> values = new ArrayList<>();
                    long rest = 0;
                    for (int side = 0; side < match.get("sides").size(); side++) {
                        long points = random.nextInt(1, 13);
                        if (kind == 7) {
                            points = side == match.get("sides").size() - 1 ? -rest : random.nextInt(-9, 10);
                            rest += points;
                        }
                        if (kind == 3) points = side == winner ? 0 : 1;
                        values.add(Map.of("sideId", match.get("sides").get(side).get("id").asLong(), "points", points,
                                "won", side == winner && !"FINAL".equals(sheet) && kind != 9));
                    }
                    Map<String, Object> note = Map.of("clientRequestId", UUID.randomUUID(), "values", values);
                    int size = ok(send("POST", path + "/entries", owner, note), 201).get("entries").size();
                    // La respuesta se perdió y se repite: no se apunta otra vez.
                    assertThat(ok(send("POST", path + "/entries", owner, note), 201).get("entries")).hasSize(size);
                }
                Map<String, Object> given = new java.util.HashMap<>();
                match.get("sides").forEach(side -> given.put(side.get("id").asString(), random.nextInt(0, 8)));
                Object finish = kind == 12 ? Map.of("points", given) : null;
                ok(send("POST", path + "/finish", owner, finish), 200);
                JsonNode done = ok(send("POST", path + "/finish", owner, finish), 200);
                assertThat(done.get("status").asText()).isEqualTo("FINISHED");
                played.add(new RandomMatch(path, games.get(kind), day, sheet, done.get("sides")));
            }
            moveNight(nightId, 1 + night * 60);
        }
        rankingAddsUp(base, owner, games, played);

        for (int step = 0; step < 9; step++) {
            RandomMatch one = played.get(random.nextInt(played.size()));
            ok(send("POST", one.path() + "/reopen", owner, null), 200);
            if (step == 0) rankingAddsUp(base, owner, games, played.stream().filter(match -> match != one).toList());
            if (step % 3 == 0) {
                // Borrarla es como si no se hubiera jugado.
                assertThat(send("DELETE", one.path(), owner, null).statusCode()).isEqualTo(200);
                played.remove(one);
            } else {
                // Reabrir y cerrar sin tocar nada la deja igual.
                assertThat(ok(send("POST", one.path() + "/finish", owner, null), 200).get("sides")).isEqualTo(one.sides());
            }
            rankingAddsUp(base, owner, games, played);
        }

        // Cambiar las reglas de un juego no toca lo ya jugado.
        for (long game : games.subList(0, 3)) {
            ok(send("PUT", base + "/games/" + game, owner, Map.of("sheet", "FINAL", "rules", Map.of("weight", 3,
                    "leaguePoints", List.of(9, 7)))), 200);
        }
        rankingAddsUp(base, owner, games, played);
    }

    /**
     * Dos móviles guardan a la vez el mismo juego: queda entero lo de uno de los dos, nunca la mezcla, y lo jugado
     * no cambia. Vale el último, sin aviso.
     */
    @Test
    void twoPhonesEditingTheSameGameLeaveOneOfTheTwoVersionsWhole() throws Exception {
        UserAccount ana = user("Ana");
        UserAccount bea = user("Bea");
        JsonNode league = ok(send("POST", "/api/board", ana, Map.of("name", "Mismo juego")), 201);
        String base = "/api/board/" + league.get("id").asLong();
        ok(send("POST", "/api/groups/join", bea, Map.of("joinCode", league.get("joinCode").asText())), 200);
        List<Long> players = new ArrayList<>();
        ok(send("GET", base, ana, null), 200).get("players").forEach(player -> players.add(player.get("id").asLong()));
        long game = ok(send("POST", base + "/games", ana, Map.of("name", "Original", "sheet", "FINAL")), 201).get("id").asLong();
        playFinal(base, ana, game, players, 30, 12);
        String before = ok(send("GET", base + "/standings", ana, null), 200).get("rows").toString();
        Map<String, Object> hers = Map.of("name", "De Ana", "sheet", "FINAL", "rules", Map.of("direction", "LOW", "weight", 2));
        Map<String, Object> other = Map.of("name", "De Bea", "sheet", "ROUND_POINTS", "rules", Map.of("target", 50, "weight", 3));
        for (int round = 0; round < 5; round++) {
            var second = new java.util.concurrent.FutureTask<>(() -> send("PUT", base + "/games/" + game, bea, other).statusCode());
            Thread.ofVirtual().start(second);
            assertThat(send("PUT", base + "/games/" + game, ana, hers).statusCode()).isEqualTo(200);
            assertThat(second.get()).isEqualTo(200);
            JsonNode saved = ok(send("GET", base, ana, null), 200).get("games").get(0);
            boolean isHers = "De Ana".equals(saved.get("name").asText());
            assertThat(saved.get("sheet").asText()).isEqualTo(isHers ? "FINAL" : "ROUND_POINTS");
            assertThat(saved.get("rules").get("weight").asInt()).isEqualTo(isHers ? 2 : 3);
        }
        // Una detrás de otra: la última.
        ok(send("PUT", base + "/games/" + game, ana, hers), 200);
        assertThat(ok(send("PUT", base + "/games/" + game, bea, other), 200).get("games").get(0).get("name").asText())
                .isEqualTo("De Bea");
        assertThat(ok(send("GET", base + "/standings", ana, null), 200).get("rows").toString()).isEqualTo(before);

        // Diciendo cuál tenían delante, solo entra uno de los dos; el otro recibe un 409 y lo guardado sigue entero.
        for (int round = 0; round < 5; round++) {
            ok(send("PUT", base + "/games/" + game, ana, Map.of("name", "Original", "sheet", "FINAL", "rules", Map.of())), 200);
            int seen = ok(send("GET", base, bea, null), 200).get("games").get(0).get("version").asInt();
            Map<String, Object> hersNow = new java.util.HashMap<>(hers);
            hersNow.put("expectedVersion", seen);
            Map<String, Object> otherNow = new java.util.HashMap<>(other);
            otherNow.put("expectedVersion", seen);
            var second = new java.util.concurrent.FutureTask<>(() -> send("PUT", base + "/games/" + game, bea, otherNow).statusCode());
            Thread.ofVirtual().start(second);
            int first = send("PUT", base + "/games/" + game, ana, hersNow).statusCode();
            assertThat(List.of(first, second.get())).containsExactlyInAnyOrder(200, 409);
            JsonNode saved = ok(send("GET", base, ana, null), 200).get("games").get(0);
            assertThat(saved.get("name").asText()).isEqualTo(first == 200 ? "De Ana" : "De Bea");
            // Con la nueva delante, sí.
            otherNow.put("expectedVersion", saved.get("version").asInt());
            JsonNode after = ok(send("PUT", base + "/games/" + game, bea, otherNow), 200).get("games").get(0);
            assertThat(after.get("name").asText()).isEqualTo("De Bea");
            assertThat(ok(send("GET", base, ana, null), 200).get("games").get(0).get("version")).isEqualTo(after.get("version"));
        }
    }

    /** La mejor marca de un juego, también después de pasar de «quien más» a «quien menos». */
    @Test
    void theBestMarkOfAGameFollowsTheRulesOfEachMatch() throws Exception {
        UserAccount ana = user("Ana");
        JsonNode league = ok(send("POST", "/api/board", ana, Map.of("name", "Marcas", "players", List.of("Bruno"))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> players = new ArrayList<>();
        league.get("players").forEach(player -> players.add(player.get("id").asLong()));
        long high = ok(send("POST", base + "/games", ana, Map.of("name", "Más", "sheet", "FINAL")), 201).get("id").asLong();
        long low = ok(send("POST", base + "/games", ana, Map.of("name", "Menos", "sheet", "FINAL", "rules",
                Map.of("direction", "LOW"))), 201).get("id").asLong();
        for (int[] result : new int[][]{{30, 12}, {18, 40}}) {
            playFinal(base, ana, high, players, result);
            playFinal(base, ana, low, players, result);
        }
        assertThat(bestMark(base, ana, players.get(0), high)).isEqualTo(30);
        assertThat(bestMark(base, ana, players.get(0), low)).isEqualTo(18);

        // Con las reglas cambiadas, lo jugado cuenta con las suyas y las partidas nuevas, con las nuevas.
        ok(send("PUT", base + "/games/" + high, ana, Map.of("sheet", "FINAL", "rules", Map.of("direction", "LOW"))), 200);
        assertThat(bestMark(base, ana, players.get(0), high)).isEqualTo(30);
        playFinal(base, ana, high, players, 7, 9);
        assertThat(bestMark(base, ana, players.get(0), high)).isEqualTo(7);
        JsonNode record = gameRecord(base, ana, players.get(0), high);
        assertThat(record.get("played").asInt()).isEqualTo(3);
        assertThat(record.get("wins").asInt()).isEqualTo(2);
        assertThat(bestMark(base, ana, players.get(0), low)).isEqualTo(18);
    }

    private void playFinal(String base, UserAccount who, long game, List<Long> players, int... points) throws Exception {
        JsonNode match = ok(send("POST", base + "/matches", who, Map.of("gameId", game, "sides",
                players.stream().map(List::of).toList())), 201);
        String path = base + "/matches/" + match.get("id").asLong();
        List<Map<String, Object>> values = new ArrayList<>();
        for (int side = 0; side < points.length; side++) {
            values.add(Map.of("sideId", match.get("sides").get(side).get("id").asLong(), "points", points[side]));
        }
        ok(send("POST", path + "/entries", who, Map.of("values", values)), 201);
        ok(send("POST", path + "/finish", who, null), 200);
    }

    private JsonNode gameRecord(String base, UserAccount who, long player, long game) throws Exception {
        for (JsonNode record : ok(send("GET", base + "/players/" + player, who, null), 200).get("games")) {
            if (record.get("gameId").asLong() == game) return record;
        }
        throw new AssertionError("Sin partidas de ese juego");
    }

    private int bestMark(String base, UserAccount who, long player, long game) throws Exception {
        return gameRecord(base, who, player, game).get("bestTotal").asInt();
    }

    /** Juntar a quien estaba apuntado dos veces: sus puntos y partidas se suman, y los demás se quedan como estaban. */
    @Test
    void mergingAPlayerAddsUpTheMatchesOfBoth() throws Exception {
        UserAccount owner = user("Organiza");
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Repetidos", "players", List.of("Marta", "Marta G."))), 201);
        String base = "/api/board/" + league.get("id").asLong();
        List<Long> ids = new ArrayList<>();
        league.get("players").forEach(player -> ids.add(player.get("id").asLong()));
        long game = ok(send("POST", base + "/games", owner, Map.of("name", "Catán", "sheet", "WINNER")), 201).get("id").asLong();
        for (long rival : List.of(ids.get(1), ids.get(2), ids.get(2))) {
            JsonNode match = ok(send("POST", base + "/matches", owner, Map.of("gameId", game, "sides",
                    List.of(List.of(ids.get(0)), List.of(rival)))), 201);
            ok(send("POST", base + "/matches/" + match.get("id").asLong() + "/entries", owner, Map.of("values", List.of(
                    Map.of("sideId", match.get("sides").get(1).get("id").asLong(), "won", true)))), 201);
        }
        ok(send("POST", base + "/players/" + ids.get(1) + "/merge", owner, Map.of("intoPlayerId", ids.get(2))), 200);
        JsonNode rows = ok(send("GET", base + "/standings", owner, null), 200).get("rows");
        assertThat(rows).hasSize(2);
        assertThat(rows.get(0).get("playerId").asLong()).isEqualTo(ids.get(2));
        assertThat(rows.get(0).get("leaguePoints").asInt()).isEqualTo(9);
        assertThat(rows.get(0).get("played").asInt()).isEqualTo(3);
        assertThat(rows.get(1).get("played").asInt()).isEqualTo(3);
        assertThat(rows.get(1).get("leaguePoints").asInt()).isZero();
    }

    private record RandomMatch(String path, long gameId, java.time.LocalDate day, String sheet, JsonNode sides) {
    }

    /** Ranking total, por juego, por temporada y «mejores noches», rehechos aparte con lo que dice cada partida. */
    private void rankingAddsUp(String base, UserAccount owner, List<Long> games, List<RandomMatch> played) throws Exception {
        String thisYear = String.valueOf(nightDay().getYear());
        List<String> queries = new ArrayList<>(List.of("season=all", "season=" + thisYear,
                "season=" + (nightDay().getYear() - 1), "season=all&mode=BEST"));
        queries.add("season=all&game=" + games.get(played.size() % games.size()));
        for (String query : queries) {
            Map<Long, Map<java.time.LocalDate, Integer>> expected = new java.util.TreeMap<>();
            for (RandomMatch match : played) {
                if (match.sides().size() == 1 && !"COOP".equals(match.sheet())) continue;
                if (query.contains("game=") && !query.endsWith("game=" + match.gameId())) continue;
                if (!query.contains("season=all") && !query.contains("season=" + match.day().getYear())) continue;
                match.sides().forEach(side -> side.get("playerIds").forEach(player -> expected
                        .computeIfAbsent(player.asLong(), id -> new java.util.HashMap<>())
                        .merge(match.day(), side.get("leaguePoints").asInt(), Integer::sum)));
            }
            Map<Long, Integer> sums = new java.util.TreeMap<>();
            expected.forEach((player, nights) -> sums.put(player, nights.values().stream()
                    .sorted(java.util.Comparator.reverseOrder()).limit(query.contains("BEST") ? 5 : 99)
                    .mapToInt(Integer::intValue).sum()));
            Map<Long, Integer> shown = new java.util.TreeMap<>();
            ok(send("GET", base + "/standings?" + query, owner, null), 200).get("rows").forEach(row ->
                    shown.put(row.get("playerId").asLong(), row.get("leaguePoints").asInt()));
            assertThat(shown).as(query).isEqualTo(sums);
        }
    }

    /** El día de juego de ahora: hasta las 6:00 cuenta como la noche anterior. */
    private static java.time.LocalDate nightDay() {
        return java.time.ZonedDateTime.now(java.time.ZoneId.of("Europe/Madrid")).minusHours(6).toLocalDate();
    }

    private static <T> List<T> atOnce(int times, java.util.concurrent.Callable<T> call) throws Exception {
        var gate = new java.util.concurrent.CountDownLatch(1);
        List<java.util.concurrent.Future<T>> calls = new ArrayList<>();
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(times)) {
            for (int i = 0; i < times; i++) {
                calls.add(pool.submit(() -> {
                    gate.await();
                    return call.call();
                }));
            }
            gate.countDown();
            List<T> results = new ArrayList<>();
            for (var one : calls) results.add(one.get());
            return results;
        }
    }

    @Test
    void aFullLeagueTurnsNewMembersAway() throws Exception {
        UserAccount owner = user("Anfitrión");
        UserAccount last = user("Último");
        UserAccount late = user("Tarde");
        List<String> guests = java.util.stream.IntStream.rangeClosed(1, 38).mapToObj(i -> "Invitado " + i).toList();
        JsonNode league = ok(send("POST", "/api/board", owner, Map.of("name", "Mesa llena", "players", guests)), 201);
        String base = "/api/board/" + league.get("id").asLong();
        Map<String, String> code = Map.of("joinCode", league.get("joinCode").asText());

        ok(send("POST", "/api/groups/join", last, code), 200);
        assertThat(ok(send("GET", base, last, null), 200).get("players")).hasSize(40);

        HttpResponse<String> rejected = send("POST", "/api/groups/join", late, code);
        assertThat(rejected.statusCode()).as(rejected.body()).isEqualTo(409);
        assertThat(rejected.body()).contains("La liga está completa: admite 40 jugadores");
        // No queda como miembro sin jugador: ni ve la liga ni aparece en ella.
        assertThat(send("GET", base, late, null).statusCode()).isEqualTo(404);
        assertThat(ok(send("GET", "/api/board", late, null), 200)).isEmpty();
        assertThat(ok(send("GET", base, owner, null), 200).get("players")).hasSize(40);

        // Quien ya estaba dentro puede repetir la entrada sin error.
        ok(send("POST", "/api/groups/join", last, code), 200);
    }

    private JsonNode ok(HttpResponse<String> response, int status) throws Exception {
        assertThat(response.statusCode()).as(response.body()).isEqualTo(status);
        return json.readTree(response.body());
    }

    private UserAccount user(String label) {
        return users.save(UserAccount.builder().googleEmail(UUID.randomUUID() + "@test.invalid")
                .googleName(label).participantName(label).profileSetupCompleted(true).build());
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
}
