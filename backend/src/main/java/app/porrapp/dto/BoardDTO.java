package app.porrapp.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Liga de juegos de mesa: reglas de los juegos, vistas de la API y peticiones. */
public final class BoardDTO {

    private BoardDTO() {
    }

    // ---- Reglas de un juego (se guardan en jsonb) ----

    /**
     * Reglas de un juego. Todo es opcional: lo que falta toma el valor por defecto de su hoja.
     *
     * @param direction    {@code HIGH} (gana quien más) o {@code LOW} (gana quien menos)
     * @param teams        {@code SOLO}, {@code TEAMS} (parejas o equipos) o {@code FACTIONS} (bandos al acabar)
     * @param target       puntos objetivo (puntos por ronda), rondas para ganar (rondas ganadas), juegos para
     *                     ganar (por juegos) o partidas para ganar (enfrentamiento)
     * @param atTarget     con puntos por ronda: {@code WIN} (quien llega gana), {@code ALONE} (igual, pero con un empate en
     *                     cabeza se juega otra ronda) u {@code OUT} (quien se pasa queda fuera)
     * @param rounds       número fijo de rondas
     * @param setPoints    hoja por juegos: puntos para cerrar un juego (40 en el mus)
     * @param leaguePoints puntos de liga por puesto (1.º, 2.º…)
     * @param drawPoints   puntos de liga de cada uno en un empate
     * @param fields       datos extra que no deciden quién gana
     * @param leagueSystem cómo se reparten los puntos de liga: por tabla de puestos (TABLE), uno por cada rival
     *                     superado (SIZE), los puntos de la propia partida (GAME) o a mano al terminar (MANUAL)
     * @param attendancePoint un punto más a cada uno solo por jugar
     * @param weight       multiplicador de los puntos de liga de este juego
     * @param mode         variante de la hoja en pantalla (orden de caída, cuenta atrás, bazas…); no cambia el cálculo
     * @param start        número del que parte cada uno en una cuenta atrás
     */
    public record Rules(String direction, String teams, Long target, String atTarget, Integer rounds,
                        Long setPoints, List<Integer> leaguePoints, Integer drawPoints,
                        @Valid List<Field> fields, String leagueSystem, Boolean attendancePoint, Integer weight,
                        @Size(max = 16) String mode, Long start) {

        public static final List<String> SYSTEMS = List.of("TABLE", "SIZE", "GAME", "MANUAL");
        public static final List<String> MODES = List.of("ELIMINATION", "COUNTDOWN", "BIDS", "CATEGORIES", "CHIPS",
                "TIME");

        public static Rules empty() {
            return new Rules(null, null, null, null, null, null, null, null, null, null, null, null, null, null);
        }

        public String system() {
            return leagueSystem == null ? "TABLE" : leagueSystem;
        }

        public int weightOrOne() {
            return weight == null ? 1 : weight;
        }

        public boolean attendance() {
            return Boolean.TRUE.equals(attendancePoint);
        }

        public boolean low() {
            return "LOW".equals(direction);
        }

        public boolean outAtTarget() {
            return "OUT".equals(atTarget);
        }

        public String teamMode() {
            return teams == null ? "SOLO" : teams;
        }

        public List<Field> fieldList() {
            return fields == null ? List.of() : fields;
        }
    }

    /**
     * Dato extra de un juego.
     *
     * @param scope {@code MATCH} (de la partida), {@code PLAYER} (de cada lado) o {@code ROUND} (contador por ronda)
     * @param type  {@code TEXT}, {@code NUMBER}, {@code BOOL} o {@code CHOICE}
     */
    public record Field(@NotBlank @Size(max = 40) String key, @NotBlank @Size(max = 40) String label,
                        @NotBlank String scope, @NotBlank String type, List<@Size(max = 40) String> options) {
    }

    // ---- Vista de la liga (pantalla Mesa) ----

    /** @param canSayWho aún puedo decir qué jugador soy: no tengo ninguno, o solo el que se creó al entrar */
    public record League(Long id, String name, String joinCode, boolean admin, Long myPlayerId,
                         List<Player> players, List<Game> games, List<MatchSummary> playing,
                         NightView tonight, List<NightView> upcoming, Leader leader, String season,
                         List<OpenTournament> openTournaments, boolean canSayWho) {
    }

    /** Torneo de un día anterior que sigue sin acabar. */
    public record OpenTournament(Long nightId, LocalDate playedOn, String gameName) {
    }

    /** @param avatarUrl foto de quien tiene cuenta; los invitados salen con sus letras */
    public record Player(Long id, String name, boolean linked, boolean me, int matches, Long userId,
                         String avatarUrl) {
    }

    /** @param version cambia con el nombre, la hoja o las reglas: quien lo edita dice cuál tenía delante */
    public record Game(Long id, String name, String templateKey, String sheet, Rules rules, int played,
                       Instant lastPlayedAt, int version) {
    }

    public record MatchSummary(Long id, Long gameId, String gameName, String sheet, String status, int number,
                               LocalDate playedOn, List<SideSummary> sides, int entries, Integer tournamentRound,
                               Instant startedAt, Instant finishedAt) {
    }

    public record SideSummary(Long id, String name, List<Long> playerIds, long total, Integer placement,
                              Integer leaguePoints) {
    }

    /** @param canDelete si quien mira puede quitarla: la programó o administra la liga */
    public record NightView(Long id, LocalDate playedOn, String title, boolean scheduled, String format,
                            Long formatGameId, List<Attendance> attendance, List<MatchSummary> matches,
                            boolean canDelete, boolean closed, boolean asked) {
    }

    public record Attendance(Long playerId, String answer) {
    }

    public record Leader(Long playerId, String name, int points) {
    }

    /** Liga en la lista del usuario. */
    public record Summary(Long id, String name, boolean admin, int players, int matches, int playing) {
    }

    // ---- Hoja de una partida ----

    public record Match(Long id, Long leagueId, String leagueName, Long nightId, LocalDate playedOn, int number,
                        Long gameId, String gameName, String sheet, Rules rules, Map<String, String> fields,
                        String status, int version, Integer tournamentRound, List<Side> sides,
                        List<Entry> entries, State state, boolean canEdit, boolean canReopen,
                        boolean canDelete, String watchToken, Instant startedAt, Instant finishedAt) {
    }

    public record Side(Long id, int seat, String name, List<Long> playerIds, List<String> playerNames,
                       Map<String, String> fields, Integer placement, Integer leaguePoints) {
    }

    public record Entry(Long id, int number, Integer set, String note, List<Value> values, Instant createdAt) {
    }

    /** Lo de un lado en un apunte; si no se dice que ganó, no ganó. */
    public record Value(@NotNull Long sideId, Long points, Boolean won, Map<String, Long> extras) {

        public Value {
            won = Boolean.TRUE.equals(won);
        }
    }

    /**
     * Estado de la partida según sus reglas, calculado en el servidor: el frontend no calcula nada.
     *
     * @param finished las reglas dan la partida por acabada (se propone terminarla)
     * @param reason   por qué ha acabado ({@code TARGET}, {@code LAST_STANDING}, {@code ROUNDS}, {@code RESULT})
     */
    public record State(List<SideState> sides, boolean finished, String reason, Integer currentSet,
                        List<Long> leaderSideIds, boolean draw) {
    }

    /**
     * @param total    lo que decide la partida: puntos, rondas ganadas, juegos ganados o partidas ganadas
     * @param current  puntos del juego en curso (hoja por juegos) o puntos acumulados (rondas ganadas)
     * @param toTarget lo que le falta para el objetivo (o para pasarse, si se queda fuera al pasarse)
     */
    public record SideState(Long sideId, long total, long current, int wins, boolean eliminated, Long toTarget,
                            int placement, Map<String, Long> extras) {
    }

    // ---- Ranking, historial y fichas ----

    /**
     * @param mode      cómo se ordena: suma de puntos (TOTAL), media por partida (AVERAGE) o mejores noches (BEST)
     * @param minPlayed partidas mínimas para entrar en la media
     */
    public record Standings(String season, List<String> seasons, Long gameId, List<StandingRow> rows,
                            List<GameStanding> games, String mode, int minPlayed) {
    }

    /**
     * @param streak racha: positiva si lleva victorias seguidas, negativa si lleva partidas sin ganar
     */
    public record StandingRow(Long playerId, String name, int leaguePoints, int played, int wins,
                              double winRate, double average, int streak, boolean qualified) {
    }

    public record GameStanding(Long gameId, String name, int played, Long leaderPlayerId, String leaderName) {
    }

    public record HistoryPage(List<NightHistory> nights, String nextCursor) {
    }

    public record NightHistory(Long id, LocalDate playedOn, String title, String format,
                               List<MatchSummary> matches, List<NightScore> scores) {
    }

    /** Lo que sumó cada uno en la quedada. */
    public record NightScore(Long playerId, String name, int leaguePoints, int wins, int played) {
    }

    public record PlayerProfile(Long id, String name, boolean linked, int played, int wins, int leaguePoints,
                                int bestStreak, int streak, List<GameRecord> games, List<Rival> rivals,
                                List<FieldStat> fieldStats, List<MatchSummary> recent) {
    }

    public record GameRecord(Long gameId, String name, int played, int wins, Long bestTotal) {
    }

    /** Cara a cara contra otro jugador: partidas juntos y cuántas veces quedó cada uno por delante. */
    public record Rival(Long playerId, String name, int together, int ahead, int behind) {
    }

    /** Estadística de un dato extra: con «rojo», jugó 10 y ganó 6. */
    public record FieldStat(Long gameId, String gameName, String field, String value, int played, int wins) {
    }

    /** Hoja de solo lectura para quien mira sin cuenta. */
    public record Watch(Match match) {
    }

    // ---- Catálogo ----

    public record Template(String key, String name, String category, List<String> aliases, String sheet,
                           Rules rules, int minPlayers, int maxPlayers, String hint) {
    }

    // ---- Torneos ----

    public record Tournament(Long nightId, String format, Long gameId, String gameName, int round,
                             boolean roundOpen, boolean finished, List<TournamentRow> table,
                             List<MatchSummary> matches) {
    }

    /** Clasificación del torneo: puntos 3-1-0 y desempates (porcentaje de los rivales y diferencia). */
    public record TournamentRow(Long playerId, String name, int points, int played, int wins, int draws,
                                int losses, double opponentsRate, long scoreDiff, boolean eliminated) {
    }

    // ---- Peticiones ----

    /**
     * @param creationKey clave de idempotencia: repetir la creación con la misma devuelve la misma liga. Sin
     *                    ella (una aplicación abierta desde antes de existir) la liga se crea sin esa protección.
     */
    public record CreateLeague(@NotBlank @Size(max = 100) String name, List<@Size(max = 40) String> players,
                               UUID creationKey) {
    }

    public record PlayerRequest(@NotBlank @Size(max = 40) String name) {
    }

    public record MergeRequest(@NotNull Long intoPlayerId) {
    }

    public record ClaimRequest(@NotNull Long playerId) {
    }

    /** @param expectedVersion al cambiar un juego, la que se tenía delante; sin ella (una copia antigua) no se mira */
    public record GameRequest(@Size(max = 60) String name, @Size(max = 60) String templateKey, String sheet,
                              @Valid Rules rules, Integer expectedVersion) {
    }

    /**
     * Nueva partida. {@code sides} lleva los jugadores de cada lado: uno por lado en juegos individuales,
     * varios por lado en parejas o equipos; en cooperativos, un solo lado con todos. Repetirla con el mismo
     * {@code clientRequestId} devuelve la partida ya creada.
     */
    public record NewMatch(@NotNull Long gameId, @NotNull List<List<Long>> sides, List<@Size(max = 60) String> sideNames,
                           Map<String, String> fields, UUID clientRequestId) {
    }

    /** Revancha: repetirla con el mismo {@code clientRequestId} devuelve la partida ya creada. */
    public record RematchRequest(UUID clientRequestId) {
    }

    /** Rehacer los lados de una partida (parejas o bandos). */
    public record SidesRequest(@NotNull List<List<Long>> sides, List<@Size(max = 60) String> sideNames,
                               Integer expectedVersion) {
    }

    public record EntryRequest(UUID clientRequestId, Integer expectedVersion, @Size(max = 120) String note,
                               @NotNull @Valid List<Value> values) {
    }

    public record FieldsRequest(Integer expectedVersion, Map<String, String> fields,
                                Map<Long, Map<String, String>> sideFields) {
    }

    /**
     * Terminar una partida.
     *
     * @param placements puestos fijados a mano por el administrador (id del lado → puesto)
     * @param points     puntos de liga de cada lado cuando el juego los reparte a mano (id del lado → puntos)
     * @param winner     quien gana diga lo que diga el marcador: un desempate, un chinchón o una victoria por
     *                   objetivo. Los demás quedan detrás, en el orden que llevaban
     */
    public record FinishRequest(Integer expectedVersion, Map<Long, Integer> placements, Map<Long, Integer> points,
                                Long winner) {
    }

    public record NightRequest(@NotNull LocalDate playedOn, @Size(max = 80) String title) {
    }

    public record AnswerRequest(@NotNull Long playerId, @NotBlank String answer) {
    }

    public record TournamentRequest(@NotBlank String format, @NotNull Long gameId, @NotNull List<Long> playerIds,
                                    @Size(max = 80) String title) {
    }
}
