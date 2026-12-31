package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO;
import app.porrapp.dto.BoardDTO.TournamentRow;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.BoardGame;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardNight;
import app.porrapp.model.BoardNightPlayer;
import app.porrapp.model.League;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.repository.BoardGameRepository;
import app.porrapp.repository.BoardMatchRepository;
import app.porrapp.repository.BoardNightPlayerRepository;
import app.porrapp.repository.BoardNightRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Quedadas en formato torneo (Magic, Warhammer, ajedrez, futbolín…): suizo, liguilla o eliminatoria, uno contra
 * uno. La app empareja cada ronda; cada emparejamiento es una partida normal y suma sus puntos de liga.
 * Clasificación 3-1-0 con desempate por porcentaje de victorias de los rivales y diferencia de marcador.
 */
@Service
@RequiredArgsConstructor
public class BoardTournamentService {

    static final int MIN_PLAYERS = 3;
    static final int MAX_PLAYERS = 32;
    /** Intentos al emparejar un suizo sin repetir: de sobra para 32 jugadores. */
    private static final int MAX_PAIRING_STEPS = 20_000;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final BoardAccess access;
    private final BoardViews views;
    private final BoardMatchService matchService;
    private final BoardNights boardNights;
    private final BoardGameRepository games;
    private final BoardNightRepository nights;
    private final BoardNightPlayerRepository nightPlayers;
    private final BoardMatchRepository matches;
    private final EntityManager entityManager;

    @Transactional
    public BoardDTO.Tournament start(String email, Long leagueId, BoardDTO.TournamentRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        String format = request.format();
        if (!Set.of(BoardNight.FORMAT_SWISS, BoardNight.FORMAT_LEAGUE, BoardNight.FORMAT_KNOCKOUT).contains(format)) {
            throw BusinessException.badRequest("Formato de torneo no válido");
        }
        BoardGame game = games.findById(request.gameId()).filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.badRequest("Juego no válido"));
        if (BoardRules.COOP.equals(game.getSheet())) throw BusinessException.badRequest("Un cooperativo no se juega en torneo");
        // Por id, como los lee state(): la liguilla necesita el mismo orden en todas las rondas para no repetir cruces.
        List<Long> players = request.playerIds().stream().filter(Objects::nonNull).distinct().sorted().toList();
        if (players.size() < MIN_PLAYERS || players.size() > MAX_PLAYERS) {
            throw BusinessException.badRequest("Un torneo necesita entre " + MIN_PLAYERS + " y " + MAX_PLAYERS + " jugadores");
        }
        if (!views.players(leagueId).keySet().containsAll(players)) throw BusinessException.badRequest("Jugador no válido");
        BoardNight night = locked(boardNights.tonight(leagueId, userId));
        if (night.getFormat() != null) throw BusinessException.conflict("Hoy ya hay un torneo: solo cabe uno al día");
        night.setFormat(format);
        night.setFormatGameId(game.getId());
        String title = BoardAccess.clean(request.title());
        if (!title.isEmpty()) night.setTitle(title);
        nights.save(night);
        for (Long playerId : players) nightPlayers.save(new BoardNightPlayer(night.getId(), playerId, "YES", true));
        nightPlayers.flush();
        createRound(league, night, game, players, List.of(), 1, userId);
        access.changed(league);
        return view(league, night);
    }

    @Transactional(readOnly = true)
    public BoardDTO.Tournament get(String email, Long leagueId, Long nightId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        return view(league, nightOf(leagueId, nightId));
    }

    /** Quedadas de la liga con un torneo sin acabar, de la más reciente a la más antigua. */
    List<BoardNight> open(Long leagueId) {
        return nights.findByLeagueIdAndFormatIsNotNullAndPlayedOnBetweenOrderByPlayedOnDesc(leagueId,
                        access.today().minusDays(BoardLeagueService.TOURNAMENT_DAYS), access.today()).stream()
                // Sin su juego (borrado) no hay nada que seguir.
                .filter(night -> night.getFormatGameId() != null && !state(night).finished).toList();
    }

    /**
     * Empareja la ronda siguiente cuando todas las partidas de la actual están terminadas. {@code round} es la que se
     * pide: si ya está emparejada (se perdió la respuesta o la ha pedido otro a la vez), se devuelve tal cual.
     */
    @Transactional
    public BoardDTO.Tournament next(String email, Long leagueId, Long nightId, Integer round) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardNight night = locked(nightOf(leagueId, nightId));
        State state = state(night);
        if (round != null && round <= state.round) return view(league, night);
        if (state.roundOpen) throw BusinessException.conflict("Terminad antes todas las partidas de la ronda");
        if (state.finished) throw BusinessException.conflict("El torneo ya ha terminado");
        if (BoardNight.FORMAT_KNOCKOUT.equals(night.getFormat()) && state.undecided) {
            throw BusinessException.conflict("Hay una eliminatoria empatada: fija el ganador antes de seguir");
        }
        BoardGame game = games.findById(night.getFormatGameId())
                .orElseThrow(() -> BusinessException.badRequest("El juego del torneo ya no existe"));
        createRound(league, night, game, state.players, state.results, state.round + 1, userId);
        access.changed(league);
        return view(league, night);
    }

    /**
     * Quita el torneo de una quedada con sus partidas, para poder empezar otro bien hecho. El resto de partidas
     * de ese día y quién va se quedan como estaban.
     */
    @Transactional
    public void cancel(String email, Long leagueId, Long nightId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        if (!league.isAdmin(userId)) throw BusinessException.forbidden("Solo el administrador cancela un torneo");
        remove(locked(nightOf(leagueId, nightId)));
        access.changed(league);
    }

    /** Los torneos ya acabados de un juego que se borra se van con él: sin partidas, volverían a salir como sin acabar. */
    void removeOf(BoardGame game) {
        nights.findByLeagueIdAndFormatGameId(game.getLeagueId(), game.getId()).forEach(this::remove);
    }

    private void remove(BoardNight night) {
        Long nightId = night.getId();
        matches.deleteAll(matches.findByNightIdOrderByIdAsc(nightId).stream()
                .filter(match -> match.getTournamentRound() != null).toList());
        night.setFormat(null);
        night.setFormatGameId(null);
        nights.save(night);
        List<BoardNightPlayer> rows = nightPlayers.findByNightIdIn(List.of(nightId));
        rows.forEach(row -> row.setInTournament(false));
        nightPlayers.saveAll(rows);
    }

    /**
     * La quedada con su fila bloqueada y releída: dos «empezar torneo» o dos «siguiente ronda» a la vez
     * entran de una en una, y la segunda ya ve lo que dejó la primera en vez de emparejar otra vez.
     */
    private BoardNight locked(BoardNight night) {
        entityManager.refresh(night, LockModeType.PESSIMISTIC_WRITE);
        return night;
    }

    private BoardNight nightOf(Long leagueId, Long nightId) {
        BoardNight night = nights.findById(nightId).filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.notFound("Torneo no encontrado"));
        if (night.getFormat() == null) throw BusinessException.notFound("Torneo no encontrado");
        return night;
    }

    // ---- Emparejamientos ----

    private void createRound(League league, BoardNight night, BoardGame game, List<Long> players,
                             List<Pairing> previous, int round, Long userId) {
        List<long[]> pairs = switch (night.getFormat()) {
            case BoardNight.FORMAT_LEAGUE -> roundRobin(leagueOrder(players, previous), round);
            case BoardNight.FORMAT_KNOCKOUT -> knockout(players, previous, round);
            default -> swiss(players, previous, round);
        };
        if (pairs.isEmpty()) throw BusinessException.conflict("No quedan emparejamientos");
        for (long[] pair : pairs) {
            matchService.start(league, game, night, List.of(List.of(pair[0]), List.of(pair[1])), null, userId, round);
        }
    }

    /** Liguilla por el método del círculo: cada ronda, todos contra todos sin repetir. */
    static List<long[]> roundRobin(List<Long> players, int round) {
        List<Long> list = new ArrayList<>(players);
        if (list.size() % 2 == 1) list.add(null);
        int n = list.size();
        if (round > n - 1) return List.of();
        List<Long> rotating = new ArrayList<>(list.subList(1, n));
        Collections.rotate(rotating, round - 1);
        List<Long> order = new ArrayList<>();
        order.add(list.getFirst());
        order.addAll(rotating);
        List<long[]> pairs = new ArrayList<>();
        for (int i = 0; i < n / 2; i++) {
            Long a = order.get(i);
            Long b = order.get(n - 1 - i);
            if (a != null && b != null) pairs.add(new long[]{a, b});
        }
        return pairs;
    }

    /**
     * El orden con el que se emparejó la liguilla. Es el de los jugadores, salvo que la plaza de uno haya pasado a
     * otro a mitad de torneo: entonces se rehace con la primera ronda, para que ningún cruce se repita ni falte.
     */
    static List<Long> leagueOrder(List<Long> players, List<Pairing> previous) {
        Map<Integer, Set<String>> played = previous.stream().collect(Collectors.groupingBy(Pairing::round,
                Collectors.mapping(pairing -> key(pairing.a, pairing.b), Collectors.toSet())));
        if (played.entrySet().stream().allMatch(entry -> roundRobin(players, entry.getKey()).stream()
                .map(pair -> key(pair[0], pair[1])).collect(Collectors.toSet()).equals(entry.getValue()))) return players;
        List<Pairing> first = previous.stream().filter(pairing -> pairing.round == 1).toList();
        List<Long> order = new ArrayList<>(byes(players, first));
        first.forEach(pairing -> order.add(pairing.a));
        first.reversed().forEach(pairing -> order.add(pairing.b));
        return order.size() == players.size() && order.containsAll(players) ? order : players;
    }

    static int roundRobinRounds(int players) {
        return players % 2 == 0 ? players - 1 : players;
    }

    static int swissRounds(int players) {
        return Math.max(1, (int) Math.ceil(Math.log(players) / Math.log(2)));
    }

    /**
     * Suizo: se ordena por puntos y se empareja con el siguiente con quien no se haya jugado, volviendo atrás si
     * así no se puede acabar la ronda. Con número impar, descansa (y gana) el peor clasificado que no haya
     * descansado aún y con quien fuera nadie repita. Solo se repite un cruce si no hay otra forma.
     */
    static List<long[]> swiss(List<Long> players, List<Pairing> previous, int round) {
        if (round > swissRounds(players.size())) return List.of();
        Map<Long, Integer> points = points(players, previous);
        Set<String> played = new HashSet<>();
        Set<Long> rested = new HashSet<>(byes(players, previous));
        for (Pairing pairing : previous) played.add(key(pairing.a, pairing.b));
        List<Long> order = new ArrayList<>(players);
        if (round == 1) Collections.shuffle(order, RANDOM);
        else order.sort(Comparator.comparingInt((Long id) -> -points.getOrDefault(id, 0)));
        List<List<Long>> options = new ArrayList<>();
        if (order.size() % 2 == 0) {
            options.add(order);
        } else {
            for (int i = order.size() - 1; i >= 0; i--) {
                if (!rested.contains(order.get(i))) options.add(without(order, i));
            }
            if (options.isEmpty()) options.add(without(order, order.size() - 1));
        }
        for (List<Long> option : options) {
            List<long[]> pairs = new ArrayList<>();
            if (pairWithoutRepeats(option, played, pairs, new int[]{MAX_PAIRING_STEPS})) return pairs;
        }
        List<long[]> pairs = new ArrayList<>();
        List<Long> pool = new ArrayList<>(options.getFirst());
        while (pool.size() >= 2) {
            Long a = pool.removeFirst();
            int pick = 0;
            for (int i = 0; i < pool.size(); i++) {
                if (!played.contains(key(a, pool.get(i)))) {
                    pick = i;
                    break;
                }
            }
            pairs.add(new long[]{a, pool.remove(pick)});
        }
        return pairs;
    }

    private static List<Long> without(List<Long> list, int index) {
        List<Long> rest = new ArrayList<>(list);
        rest.remove(index);
        return rest;
    }

    /** Empareja al primero con el más cercano que deje emparejar al resto; {@code steps} acota la búsqueda. */
    private static boolean pairWithoutRepeats(List<Long> pool, Set<String> played, List<long[]> pairs, int[] steps) {
        if (pool.isEmpty()) return true;
        Long a = pool.getFirst();
        for (int i = 1; i < pool.size(); i++) {
            if (played.contains(key(a, pool.get(i)))) continue;
            if (steps[0]-- <= 0) return false;
            pairs.add(new long[]{a, pool.get(i)});
            if (pairWithoutRepeats(without(without(pool, i), 0), played, pairs, steps)) return true;
            pairs.removeLast();
        }
        return false;
    }

    /**
     * Eliminatoria: en la primera ronda se sortea; luego pasan los ganadores. Si son impares, uno pasa sin jugar:
     * el último que no haya descansado aún.
     */
    static List<long[]> knockout(List<Long> players, List<Pairing> previous, int round) {
        List<Long> alive;
        if (round == 1) {
            alive = new ArrayList<>(players);
            Collections.shuffle(alive, RANDOM);
        } else {
            Set<Long> losers = previous.stream().map(Pairing::loser).filter(Objects::nonNull).collect(Collectors.toSet());
            alive = players.stream().filter(id -> !losers.contains(id)).collect(Collectors.toCollection(ArrayList::new));
        }
        if (alive.size() < 2) return List.of();
        if (alive.size() % 2 == 1) {
            Set<Long> rested = new HashSet<>(byes(players, previous));
            int resting = alive.size() - 1;
            while (resting > 0 && rested.contains(alive.get(resting))) resting--;
            alive.remove(rested.contains(alive.get(resting)) ? alive.size() - 1 : resting);
        }
        List<long[]> pairs = new ArrayList<>();
        for (int i = 0; i + 1 < alive.size(); i += 2) pairs.add(new long[]{alive.get(i), alive.get(i + 1)});
        return pairs;
    }

    private static String key(long a, long b) {
        return Math.min(a, b) + "-" + Math.max(a, b);
    }

    /** Quién descansó en cada ronda ya jugada. */
    private static List<Long> byes(List<Long> players, List<Pairing> previous) {
        Map<Integer, Set<Long>> byRound = new HashMap<>();
        for (Pairing pairing : previous) {
            Set<Long> set = byRound.computeIfAbsent(pairing.round, r -> new HashSet<>());
            set.add(pairing.a);
            set.add(pairing.b);
        }
        List<Long> rested = new ArrayList<>();
        byRound.values().forEach(set -> players.stream().filter(id -> !set.contains(id)).forEach(rested::add));
        return rested;
    }

    private static Map<Long, Integer> points(List<Long> players, List<Pairing> previous) {
        Map<Long, Integer> points = new HashMap<>();
        for (Pairing pairing : previous) {
            if (!pairing.finished) continue;
            if (pairing.draw) {
                points.merge(pairing.a, 1, Integer::sum);
                points.merge(pairing.b, 1, Integer::sum);
            } else if (pairing.winner() != null) {
                points.merge(pairing.winner(), 3, Integer::sum);
            }
        }
        for (Long id : byes(players, previous)) points.merge(id, 3, Integer::sum);
        return points;
    }

    // ---- Estado y clasificación ----

    /** Un emparejamiento jugado o en juego. */
    record Pairing(int round, long a, long b, boolean finished, boolean draw, Integer winnerSeat, long scoreA, long scoreB) {

        Long winner() {
            return winnerSeat == null ? null : winnerSeat == 0 ? a : b;
        }

        Long loser() {
            return winnerSeat == null ? null : winnerSeat == 0 ? b : a;
        }
    }

    private static final class State {
        List<Long> players;
        List<Pairing> results = new ArrayList<>();
        List<BoardMatch> matches = new ArrayList<>();
        int round;
        boolean roundOpen;
        boolean undecided;
        boolean finished;
    }

    /**
     * Los elegidos al empezar el torneo. Los torneos anteriores a guardarlo no marcan a nadie: siguen con
     * quienes contestaron que sí.
     */
    static List<Long> participants(List<BoardNightPlayer> rows) {
        boolean chosen = rows.stream().anyMatch(BoardNightPlayer::isInTournament);
        return rows.stream().filter(row -> chosen ? row.isInTournament() : "YES".equals(row.getAnswer()))
                .map(BoardNightPlayer::getPlayerId).sorted().toList();
    }

    private State state(BoardNight night) {
        State state = new State();
        state.players = participants(nightPlayers.findByNightIdIn(List.of(night.getId())));
        state.matches = matches.findByNightIdOrderByIdAsc(night.getId()).stream()
                .filter(match -> match.getTournamentRound() != null).toList();
        Map<Long, BoardViews.MatchData> data = views.loadAll(state.matches);
        for (BoardMatch match : state.matches) {
            BoardViews.MatchData one = data.get(match.getId());
            if (one.sides().size() != 2) continue;
            long a = one.playersBySide().getOrDefault(one.sides().get(0).getId(), List.of(0L)).getFirst();
            long b = one.playersBySide().getOrDefault(one.sides().get(1).getId(), List.of(0L)).getFirst();
            boolean finished = !match.isPlaying();
            Integer pa = one.sides().get(0).getPlacement();
            Integer pb = one.sides().get(1).getPlacement();
            boolean draw = finished && Objects.equals(pa, pb);
            Integer winnerSeat = !finished || draw || pa == null || pb == null ? null : pa < pb ? 0 : 1;
            long sa = one.sides().get(0).getFinalTotal() == null ? 0 : one.sides().get(0).getFinalTotal();
            long sb = one.sides().get(1).getFinalTotal() == null ? 0 : one.sides().get(1).getFinalTotal();
            // Si gana quien menos suma, la diferencia a favor es la contraria; en juegos o rondas ganadas, no.
            boolean low = match.getRules().low() && (winnerSeat == null || (winnerSeat == 0 ? sa < sb : sb < sa));
            state.results.add(new Pairing(match.getTournamentRound(), a, b, finished, draw, winnerSeat,
                    low ? -sa : sa, low ? -sb : sb));
            state.round = Math.max(state.round, match.getTournamentRound());
        }
        state.roundOpen = state.results.stream().anyMatch(p -> !p.finished);
        state.undecided = state.results.stream().anyMatch(p -> p.round == state.round && p.draw);
        int players = state.players.size();
        state.finished = !state.roundOpen && switch (night.getFormat()) {
            case BoardNight.FORMAT_LEAGUE -> state.round >= roundRobinRounds(players);
            case BoardNight.FORMAT_KNOCKOUT -> !state.undecided && knockout(state.players, state.results,
                    state.round + 1).isEmpty();
            default -> state.round >= swissRounds(players);
        };
        return state;
    }

    BoardDTO.Tournament view(League league, BoardNight night) {
        State state = state(night);
        Map<Long, ScoreTrackerPlayer> roster = views.players(league.getId());
        Map<Long, int[]> record = new LinkedHashMap<>(); // ganadas, empatadas, perdidas, puntos
        Map<Long, Long> diff = new HashMap<>();
        Map<Long, List<Long>> opponents = new HashMap<>();
        Map<Long, Integer> knockedOut = new HashMap<>(); // ronda en la que cayó cada uno
        state.players.forEach(id -> record.put(id, new int[4]));
        for (Pairing pairing : state.results) {
            if (!pairing.finished) continue;
            opponents.computeIfAbsent(pairing.a, id -> new ArrayList<>()).add(pairing.b);
            opponents.computeIfAbsent(pairing.b, id -> new ArrayList<>()).add(pairing.a);
            diff.merge(pairing.a, pairing.scoreA - pairing.scoreB, Long::sum);
            diff.merge(pairing.b, pairing.scoreB - pairing.scoreA, Long::sum);
            int[] ra = record.computeIfAbsent(pairing.a, id -> new int[4]);
            int[] rb = record.computeIfAbsent(pairing.b, id -> new int[4]);
            if (pairing.draw) {
                ra[1]++;
                rb[1]++;
                ra[3]++;
                rb[3]++;
            } else if (pairing.winner() != null) {
                int[] win = pairing.winner() == pairing.a ? ra : rb;
                int[] loss = win == ra ? rb : ra;
                win[0]++;
                win[3] += 3;
                loss[2]++;
                if (BoardNight.FORMAT_KNOCKOUT.equals(night.getFormat())) knockedOut.put(pairing.loser(), pairing.round);
            }
        }
        if (!BoardNight.FORMAT_LEAGUE.equals(night.getFormat())) {
            List<Pairing> closed = state.results.stream().filter(p -> p.round <= state.round && !state.roundOpen
                    || p.round < state.round).toList();
            // Quien ya ha caído no descansa: solo no juega más. El descanso de antes de caer sí le cuenta.
            for (int round = 1; round <= state.round; round++) {
                int number = round;
                for (Long id : byes(state.players, closed.stream().filter(p -> p.round == number).toList())) {
                    if (knockedOut.getOrDefault(id, Integer.MAX_VALUE) >= number) record.get(id)[3] += 3;
                }
            }
        }
        Map<Long, Double> winRate = new HashMap<>();
        record.forEach((id, row) -> {
            int games = row[0] + row[1] + row[2];
            winRate.put(id, games == 0 ? 0 : Math.max(1.0 / 3, (row[0] + row[1] / 2.0) / games));
        });
        List<TournamentRow> table = new ArrayList<>();
        record.forEach((id, row) -> {
            double omw = opponents.getOrDefault(id, List.of()).stream().mapToDouble(o -> winRate.getOrDefault(o, 0.0))
                    .average().orElse(0);
            ScoreTrackerPlayer player = roster.get(id);
            table.add(new TournamentRow(id, player == null ? "?" : player.getName(), row[3], row[0] + row[1] + row[2],
                    row[0], row[1], row[2], Math.round(omw * 1000) / 10.0, diff.getOrDefault(id, 0L),
                    knockedOut.containsKey(id)));
        });
        // En una eliminatoria va delante quien ha caído más tarde.
        table.sort(Comparator.comparing(TournamentRow::eliminated)
                .thenComparing(row -> -knockedOut.getOrDefault(row.playerId(), 0))
                .thenComparing(Comparator.comparingInt(TournamentRow::points).reversed())
                .thenComparing(Comparator.comparingDouble(TournamentRow::opponentsRate).reversed())
                .thenComparing(Comparator.comparingLong(TournamentRow::scoreDiff).reversed()));
        Map<Long, BoardViews.MatchData> data = views.loadAll(state.matches);
        BoardGame game = night.getFormatGameId() == null ? null : games.findById(night.getFormatGameId()).orElse(null);
        String gameName = game == null ? "Juego" : game.getName();
        List<BoardDTO.MatchSummary> summaries = state.matches.stream()
                .map(match -> views.summary(data.get(match.getId()), gameName, night.getPlayedOn())).toList();
        return new BoardDTO.Tournament(night.getId(), night.getFormat(), night.getFormatGameId(), gameName,
                state.round, state.roundOpen, state.finished, table, summaries);
    }
}
