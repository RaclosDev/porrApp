package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO;
import app.porrapp.dto.BoardDTO.FieldStat;
import app.porrapp.dto.BoardDTO.GameRecord;
import app.porrapp.dto.BoardDTO.GameStanding;
import app.porrapp.dto.BoardDTO.MatchSummary;
import app.porrapp.dto.BoardDTO.NightHistory;
import app.porrapp.dto.BoardDTO.NightScore;
import app.porrapp.dto.BoardDTO.Rival;
import app.porrapp.dto.BoardDTO.StandingRow;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.BoardGame;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.model.BoardNight;
import app.porrapp.model.BoardSidePlayer;
import app.porrapp.model.League;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.repository.BoardGameRepository;
import app.porrapp.repository.BoardMatchRepository;
import app.porrapp.repository.BoardMatchSideRepository;
import app.porrapp.repository.BoardNightRepository;
import app.porrapp.repository.BoardSidePlayerRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.BinaryOperator;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Ranking, historial y fichas de una liga de juegos. Todo sale de los resultados guardados al terminar cada
 * partida (puesto y puntos de liga), sin recalcular la historia apunte a apunte.
 */
@Service
@RequiredArgsConstructor
public class BoardStatsService {

    static final String TOTAL = "TOTAL";
    static final String AVERAGE = "AVERAGE";
    static final String BEST = "BEST";
    static final List<String> MODES = List.of(TOTAL, AVERAGE, BEST);
    /** En «mejores noches» cuentan las cinco mejores de cada uno. */
    static final int BEST_NIGHTS = 5;

    static final int HISTORY_PAGE = 10;

    private final BoardAccess access;
    private final BoardGameRepository games;
    private final BoardNightRepository nights;
    private final BoardMatchRepository matches;
    private final BoardMatchSideRepository sides;
    private final BoardSidePlayerRepository sidePlayers;
    private final BoardViews views;

    /** Un lado de una partida terminada, ya con su resultado. */
    record SideResult(Long sideId, List<Long> playerIds, int placement, int leaguePoints, long total,
                      Map<String, String> fields) {
    }

    /** Una partida terminada, lista para las estadísticas. */
    record Result(BoardMatch match, LocalDate playedOn, List<SideResult> sides, boolean draw) {

        Long gameId() {
            return match.getGameId();
        }

        Instant at() {
            return match.getFinishedAt() == null ? match.getStartedAt() : match.getFinishedAt();
        }

        boolean coop() {
            return BoardRules.COOP.equals(match.getSheet());
        }

        /**
         * En solitario, sin rival: se guarda, pero ni suma ni cuenta como victoria. Las antiguas que se llevaron
         * puntos siguen contando.
         */
        boolean solo() {
            return sides.size() == 1 && !coop() && sides.getFirst().leaguePoints() == 0;
        }

        /** De dos marcas del juego, la mejor: la más baja si gana quien menos suma. */
        BinaryOperator<Long> best() {
            return match.getRules().low() ? BinaryOperator.minBy(Comparator.naturalOrder())
                    : BinaryOperator.maxBy(Comparator.naturalOrder());
        }

        /** Ha ganado: primero sin empate general (en cooperativo, si se superó). */
        boolean won(SideResult side) {
            return side.placement() == 1 && !draw;
        }

        SideResult sideOf(Long playerId) {
            return sides.stream().filter(side -> side.playerIds().contains(playerId)).findFirst().orElse(null);
        }
    }

    /** Partidas terminadas de la liga, de la más antigua a la más reciente. */
    List<Result> results(Long leagueId) {
        List<BoardMatch> finished = matches.findByLeagueIdAndStatusOrderByIdAsc(leagueId, BoardMatch.FINISHED);
        if (finished.isEmpty()) return List.of();
        Map<Long, LocalDate> playedOn = nights.findByIdIn(finished.stream().map(BoardMatch::getNightId)
                        .collect(Collectors.toSet())).stream()
                .collect(Collectors.toMap(BoardNight::getId, BoardNight::getPlayedOn));
        Map<Long, List<BoardMatchSide>> sidesByMatch = sides.findByLeagueId(leagueId).stream()
                .collect(Collectors.groupingBy(BoardMatchSide::getMatchId));
        Map<Long, List<Long>> playersBySide = sidePlayers.findByLeagueId(leagueId).stream()
                .collect(Collectors.groupingBy(BoardSidePlayer::getSideId,
                        Collectors.mapping(BoardSidePlayer::getPlayerId, Collectors.toList())));
        List<Result> list = new ArrayList<>();
        for (BoardMatch match : finished) {
            List<SideResult> sideResults = sidesByMatch.getOrDefault(match.getId(), List.of()).stream()
                    .sorted(Comparator.comparingInt(BoardMatchSide::getSeat))
                    .map(side -> new SideResult(side.getId(), playersBySide.getOrDefault(side.getId(), List.of()),
                            side.getPlacement() == null ? 1 : side.getPlacement(),
                            side.getLeaguePoints() == null ? 0 : side.getLeaguePoints(),
                            side.getFinalTotal() == null ? 0 : side.getFinalTotal(), side.getFields()))
                    .toList();
            boolean coop = BoardRules.COOP.equals(match.getSheet());
            boolean draw = !coop && sideResults.size() > 1 && sideResults.stream().allMatch(side -> side.placement() == 1);
            list.add(new Result(match, playedOn.get(match.getNightId()), sideResults, draw));
        }
        list.sort(Comparator.comparing(Result::playedOn, Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparing(Result::at));
        return list;
    }

    static String season(LocalDate day) {
        return day == null ? "" : String.valueOf(day.getYear());
    }

    // ---- Ranking ----

    @Transactional(readOnly = true)
    public BoardDTO.Standings standings(String email, Long leagueId, Long gameId, String season, String mode) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        return standings(league, gameId, season, mode != null && MODES.contains(mode) ? mode : TOTAL);
    }

    BoardDTO.Standings standings(League league, Long gameId, String season) {
        return standings(league, gameId, season, TOTAL);
    }

    BoardDTO.Standings standings(League league, Long gameId, String season, String mode) {
        List<Result> all = results(league.getId());
        Set<String> seasons = new TreeSet<>(Comparator.reverseOrder());
        all.forEach(result -> seasons.add(season(result.playedOn())));
        String current = season(access.today());
        seasons.add(current);
        String wanted = season == null || season.isBlank() ? current : season;
        List<Result> inSeason = all.stream().filter(result -> !result.solo())
                .filter(result -> "all".equals(wanted) || wanted.equals(season(result.playedOn()))).toList();
        List<Result> filtered = gameId == null ? inSeason
                : inSeason.stream().filter(result -> gameId.equals(result.gameId())).toList();
        Map<Long, ScoreTrackerPlayer> roster = views.players(league.getId());
        List<StandingRow> rows = rows(filtered, roster, mode);
        Map<Long, BoardGame> gameById = games.findByLeagueIdOrderByIdAsc(league.getId()).stream()
                .collect(Collectors.toMap(BoardGame::getId, Function.identity()));
        List<GameStanding> perGame = new ArrayList<>();
        Map<Long, List<Result>> byGame = inSeason.stream().collect(Collectors.groupingBy(Result::gameId,
                LinkedHashMap::new, Collectors.toList()));
        byGame.forEach((id, list) -> {
            List<StandingRow> gameRows = rows(list, roster, TOTAL);
            StandingRow leader = gameRows.isEmpty() ? null : gameRows.getFirst();
            BoardGame game = gameById.get(id);
            perGame.add(new GameStanding(id, game == null ? "Juego" : game.getName(), list.size(),
                    leader == null ? null : leader.playerId(), leader == null ? null : leader.name()));
        });
        perGame.sort(Comparator.comparingInt(GameStanding::played).reversed());
        return new BoardDTO.Standings(wanted, List.copyOf(seasons), gameId, rows, perGame, mode, minPlayed(rows));
    }

    /** Para entrar en la media hace falta haber jugado un tercio de lo que ha jugado quien más. */
    static int minPlayed(List<StandingRow> rows) {
        int most = rows.stream().mapToInt(StandingRow::played).max().orElse(0);
        return Math.max(1, (most + 2) / 3);
    }

    /**
     * Orden: más puntos; a igualdad, más victorias y, después, menos partidas jugadas. Con «BEST» los puntos son
     * los de las mejores noches de cada uno; con «AVERAGE» manda la media por partida y quien ha jugado poco va
     * al final.
     */
    private List<StandingRow> rows(List<Result> results, Map<Long, ScoreTrackerPlayer> roster, String mode) {
        Map<Long, int[]> totals = new LinkedHashMap<>(); // puntos, jugadas, ganadas
        Map<Long, List<Boolean>> sequence = new HashMap<>();
        Map<Long, Map<LocalDate, Integer>> nights = new HashMap<>();
        for (Result result : results) {
            for (SideResult side : result.sides()) {
                boolean won = result.won(side);
                for (Long playerId : side.playerIds()) {
                    int[] row = totals.computeIfAbsent(playerId, id -> new int[3]);
                    row[0] += side.leaguePoints();
                    row[1]++;
                    if (won) row[2]++;
                    sequence.computeIfAbsent(playerId, id -> new ArrayList<>()).add(won);
                    if (result.playedOn() != null) {
                        nights.computeIfAbsent(playerId, id -> new HashMap<>())
                                .merge(result.playedOn(), side.leaguePoints(), Integer::sum);
                    }
                }
            }
        }
        int most = totals.values().stream().mapToInt(row -> row[1]).max().orElse(0);
        int minimum = Math.max(1, (most + 2) / 3);
        List<StandingRow> rows = new ArrayList<>();
        totals.forEach((playerId, row) -> {
            ScoreTrackerPlayer player = roster.get(playerId);
            if (player == null) return;
            int points = row[0];
            if (BEST.equals(mode)) {
                points = nights.getOrDefault(playerId, Map.of()).values().stream()
                        .sorted(Comparator.reverseOrder()).limit(BEST_NIGHTS).mapToInt(Integer::intValue).sum();
            }
            rows.add(new StandingRow(playerId, player.getName(), points, row[1], row[2],
                    row[1] == 0 ? 0 : Math.round(row[2] * 1000.0 / row[1]) / 10.0,
                    row[1] == 0 ? 0 : Math.round(row[0] * 100.0 / row[1]) / 100.0,
                    streak(sequence.getOrDefault(playerId, List.of())),
                    !AVERAGE.equals(mode) || row[1] >= minimum));
        });
        Comparator<StandingRow> byPoints = Comparator.comparingInt(StandingRow::leaguePoints).reversed()
                .thenComparing(Comparator.comparingInt(StandingRow::wins).reversed())
                .thenComparingInt(StandingRow::played);
        Comparator<StandingRow> order = AVERAGE.equals(mode)
                ? Comparator.comparing(StandingRow::qualified).reversed()
                .thenComparing(Comparator.comparingDouble(StandingRow::average).reversed()).thenComparing(byPoints)
                : byPoints;
        rows.sort(order.thenComparing(StandingRow::name));
        return rows;
    }

    /** Racha actual: victorias seguidas (positiva) o partidas seguidas sin ganar (negativa). */
    static int streak(List<Boolean> sequence) {
        if (sequence.isEmpty()) return 0;
        boolean last = sequence.getLast();
        int count = 0;
        for (int i = sequence.size() - 1; i >= 0 && sequence.get(i) == last; i--) count++;
        return last ? count : -count;
    }

    static int bestStreak(List<Boolean> sequence) {
        int best = 0;
        int run = 0;
        for (boolean won : sequence) {
            run = won ? run + 1 : 0;
            best = Math.max(best, run);
        }
        return best;
    }

    /** El que más puntos de liga lleva esta temporada. */
    BoardDTO.Leader leader(League league) {
        BoardDTO.Standings standings = standings(league, null, null);
        if (standings.rows().isEmpty()) return null;
        StandingRow first = standings.rows().getFirst();
        return new BoardDTO.Leader(first.playerId(), first.name(), first.leaguePoints());
    }

    // ---- Historial ----

    @Transactional(readOnly = true)
    public BoardDTO.HistoryPage history(String email, Long leagueId, String cursor) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        LocalDate before;
        try {
            before = cursor == null || cursor.isBlank() ? access.today().plusDays(1) : LocalDate.parse(cursor);
        } catch (java.time.format.DateTimeParseException e) {
            throw BusinessException.badRequest("Cursor no válido");
        }
        List<BoardNight> page = nights.findByLeagueIdAndPlayedOnLessThanOrderByPlayedOnDesc(leagueId, before,
                PageRequest.of(0, HISTORY_PAGE));
        if (page.isEmpty()) return new BoardDTO.HistoryPage(List.of(), null);
        Map<Long, BoardGame> gameById = games.findByLeagueIdOrderByIdAsc(leagueId).stream()
                .collect(Collectors.toMap(BoardGame::getId, Function.identity()));
        Map<Long, ScoreTrackerPlayer> roster = views.players(leagueId);
        List<BoardMatch> nightMatches = matches.findByNightIdInOrderByIdAsc(page.stream().map(BoardNight::getId).toList());
        Map<Long, BoardViews.MatchData> data = views.loadAll(nightMatches);
        Map<Long, List<BoardMatch>> byNight = nightMatches.stream().collect(Collectors.groupingBy(BoardMatch::getNightId));
        List<NightHistory> list = new ArrayList<>();
        for (BoardNight night : page) {
            List<BoardMatch> own = byNight.getOrDefault(night.getId(), List.of());
            if (own.isEmpty()) continue;
            List<MatchSummary> summaries = own.stream().map(match -> views.summary(data.get(match.getId()),
                    gameName(gameById, match.getGameId()), night.getPlayedOn())).toList();
            list.add(new NightHistory(night.getId(), night.getPlayedOn(), night.getTitle(), night.getFormat(),
                    summaries, nightScores(summaries, roster)));
        }
        String next = page.size() < HISTORY_PAGE ? null : page.getLast().getPlayedOn().toString();
        return new BoardDTO.HistoryPage(list, next);
    }

    static List<NightScore> nightScores(List<MatchSummary> summaries, Map<Long, ScoreTrackerPlayer> roster) {
        Map<Long, int[]> totals = new LinkedHashMap<>();
        for (MatchSummary summary : summaries) {
            if (!BoardMatch.FINISHED.equals(summary.status()) || solo(summary)) continue;
            boolean draw = summary.sides().size() > 1
                    && summary.sides().stream().allMatch(side -> Objects.equals(side.placement(), 1));
            for (BoardDTO.SideSummary side : summary.sides()) {
                boolean won = Objects.equals(side.placement(), 1) && !draw;
                for (Long playerId : side.playerIds()) {
                    int[] row = totals.computeIfAbsent(playerId, id -> new int[3]);
                    row[0] += side.leaguePoints() == null ? 0 : side.leaguePoints();
                    if (won) row[1]++;
                    row[2]++;
                }
            }
        }
        return totals.entrySet().stream()
                .filter(entry -> roster.containsKey(entry.getKey()))
                .map(entry -> new NightScore(entry.getKey(), roster.get(entry.getKey()).getName(),
                        entry.getValue()[0], entry.getValue()[1], entry.getValue()[2]))
                .sorted(Comparator.comparingInt(NightScore::leaguePoints).reversed()
                        .thenComparing(Comparator.comparingInt(NightScore::wins).reversed()))
                .toList();
    }

    /** Lo mismo que {@link Result#solo()}, para el resumen de una partida. */
    private static boolean solo(MatchSummary summary) {
        if (summary.sides().size() != 1 || BoardRules.COOP.equals(summary.sheet())) return false;
        Integer points = summary.sides().getFirst().leaguePoints();
        return points == null || points == 0;
    }

    static String gameName(Map<Long, BoardGame> games, Long gameId) {
        BoardGame game = games.get(gameId);
        return game == null ? "Juego" : game.getName();
    }

    // ---- Ficha de jugador ----

    @Transactional(readOnly = true)
    public BoardDTO.PlayerProfile profile(String email, Long leagueId, Long playerId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        Map<Long, ScoreTrackerPlayer> roster = views.players(leagueId);
        ScoreTrackerPlayer player = roster.get(playerId);
        if (player == null) throw BusinessException.notFound("Jugador no encontrado");
        List<Result> all = results(league.getId()).stream().filter(result -> result.sideOf(playerId) != null).toList();
        Map<Long, BoardGame> gameById = games.findByLeagueIdOrderByIdAsc(leagueId).stream()
                .collect(Collectors.toMap(BoardGame::getId, Function.identity()));
        List<Boolean> sequence = new ArrayList<>();
        int points = 0;
        Map<Long, int[]> perGame = new LinkedHashMap<>();
        Map<Long, Long> bestTotal = new HashMap<>();
        Map<Long, int[]> rivals = new LinkedHashMap<>();
        Map<String, int[]> fieldStats = new LinkedHashMap<>();
        for (Result result : all) {
            SideResult mine = result.sideOf(playerId);
            // En solitario solo cuenta para la mejor marca del juego.
            if (result.solo()) {
                perGame.computeIfAbsent(result.gameId(), id -> new int[2]);
                bestTotal.merge(result.gameId(), mine.total(), result.best());
                continue;
            }
            boolean won = result.won(mine);
            sequence.add(won);
            points += mine.leaguePoints();
            int[] game = perGame.computeIfAbsent(result.gameId(), id -> new int[2]);
            game[0]++;
            if (won) game[1]++;
            bestTotal.merge(result.gameId(), mine.total(), result.best());
            for (SideResult other : result.sides()) {
                if (other == mine) continue;
                for (Long rivalId : other.playerIds()) {
                    int[] row = rivals.computeIfAbsent(rivalId, id -> new int[3]);
                    row[0]++;
                    if (mine.placement() < other.placement()) row[1]++;
                    else if (mine.placement() > other.placement()) row[2]++;
                }
            }
            mine.fields().forEach((key, value) -> {
                if (value == null || value.isBlank()) return;
                // En un cooperativo, lo de cada uno cuenta solo para él.
                int at = key.lastIndexOf(BoardMatchService.PLAYER_MARK);
                if (at >= 0 && !key.substring(at + 1).equals(String.valueOf(playerId))) return;
                String field = at < 0 ? key : key.substring(0, at);
                int[] row = fieldStats.computeIfAbsent(result.gameId() + "\u0000" + field + "\u0000" + value,
                        id -> new int[2]);
                row[0]++;
                if (won) row[1]++;
            });
        }
        List<GameRecord> gameRecords = perGame.entrySet().stream()
                .map(entry -> new GameRecord(entry.getKey(), gameName(gameById, entry.getKey()), entry.getValue()[0],
                        entry.getValue()[1], bestTotal.get(entry.getKey())))
                .sorted(Comparator.comparingInt(GameRecord::played).reversed()).toList();
        List<Rival> rivalList = rivals.entrySet().stream().filter(entry -> roster.containsKey(entry.getKey()))
                .map(entry -> new Rival(entry.getKey(), roster.get(entry.getKey()).getName(), entry.getValue()[0],
                        entry.getValue()[1], entry.getValue()[2]))
                .sorted(Comparator.comparingInt(Rival::together).reversed()).limit(10).toList();
        List<FieldStat> fields = fieldStats.entrySet().stream().map(entry -> {
            String[] parts = entry.getKey().split("\u0000", 3);
            Long gameId = Long.valueOf(parts[0]);
            BoardGame game = gameById.get(gameId);
            String label = game == null ? parts[1] : game.getRules().fieldList().stream()
                    .filter(field -> field.key().equals(parts[1])).map(BoardDTO.Field::label).findFirst().orElse(parts[1]);
            return new FieldStat(gameId, gameName(gameById, gameId), label, parts[2], entry.getValue()[0],
                    entry.getValue()[1]);
        }).sorted(Comparator.comparingInt(FieldStat::played).reversed()).limit(20).toList();
        List<BoardMatch> recentMatches = all.reversed().stream().filter(result -> !result.solo()).limit(10).map(Result::match).toList();
        Map<Long, BoardViews.MatchData> data = views.loadAll(recentMatches);
        Map<Long, LocalDate> days = all.stream().collect(Collectors.toMap(result -> result.match().getId(),
                Result::playedOn, (a, b) -> a));
        List<MatchSummary> recent = recentMatches.stream().map(match -> views.summary(data.get(match.getId()),
                gameName(gameById, match.getGameId()), days.get(match.getId()))).toList();
        int wins = (int) sequence.stream().filter(Boolean::booleanValue).count();
        return new BoardDTO.PlayerProfile(playerId, player.getName(), player.getUserId() != null, sequence.size(), wins,
                points, bestStreak(sequence), streak(sequence), gameRecords, rivalList, fields, recent);
    }
}
