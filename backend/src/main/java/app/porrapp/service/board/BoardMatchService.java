package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO;
import app.porrapp.dto.BoardDTO.Field;
import app.porrapp.dto.BoardDTO.Rules;
import app.porrapp.dto.BoardDTO.Value;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.BoardEntry;
import app.porrapp.model.BoardEntryValue;
import app.porrapp.model.BoardGame;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.model.BoardNight;
import app.porrapp.model.BoardNightPlayer;
import app.porrapp.model.BoardSidePlayer;
import app.porrapp.model.League;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.repository.BoardEntryRepository;
import app.porrapp.repository.BoardEntryValueRepository;
import app.porrapp.repository.BoardGameRepository;
import app.porrapp.repository.BoardMatchRepository;
import app.porrapp.repository.BoardMatchSideRepository;
import app.porrapp.repository.BoardNightPlayerRepository;
import app.porrapp.repository.BoardNightRepository;
import app.porrapp.repository.BoardSidePlayerRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.service.league.ScoreDayStartedEvent;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Las partidas: empezarlas, apuntar, corregir, terminar, reabrir, revancha y verlas sin cuenta. Cualquier
 * miembro apunta, termina y reabre durante la misma quedada; el administrador, siempre.
 */
@Service
@RequiredArgsConstructor
public class BoardMatchService {

    static final int MAX_SIDES = 20;
    static final int MAX_MATCH_PLAYERS = 20;
    static final int MAX_ENTRIES = 500;
    /** Las del torneo no cuentan: ya las limita su número de jugadores. */
    static final int MAX_MATCHES_PER_NIGHT = 100;
    static final long MAX_POINTS = 1_000_000;
    static final int MAX_FIELD_LENGTH = 60;
    /** Separa el dato del jugador que lo lleva, en los cooperativos. */
    static final String PLAYER_MARK = "#";
    /** Quien mira sin cuenta ve la partida hasta medio día después de terminar. */
    static final Duration WATCH_AFTER_FINISH = Duration.ofHours(12);
    private static final String TOKEN_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final BoardAccess access;
    private final BoardViews views;
    private final BoardResults results;
    private final LeagueRepository leagues;
    private final BoardGameRepository games;
    private final BoardNightRepository nights;
    private final BoardNightPlayerRepository nightPlayers;
    private final BoardMatchRepository matches;
    private final BoardMatchSideRepository sides;
    private final BoardSidePlayerRepository sidePlayers;
    private final BoardEntryRepository entries;
    private final BoardEntryValueRepository values;
    private final ApplicationEventPublisher events;

    // ---- Empezar ----

    @Transactional
    public BoardDTO.Match create(String email, Long leagueId, BoardDTO.NewMatch request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardGame game = games.findById(request.gameId()).filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.badRequest("Juego no válido"));
        // Con la quedada bloqueada, un reintento que llega a la vez que la primera petición ya ve su partida.
        BoardNight night = lockedTonight(leagueId, userId);
        if (request.clientRequestId() != null) {
            BoardMatch existing = matches.findByLeagueIdAndClientRequestId(leagueId, request.clientRequestId())
                    .orElse(null);
            if (existing != null) return view(league, existing, userId);
        }
        BoardMatch match = start(league, game, night, request.sides(), request.sideNames(), userId, null);
        match.setClientRequestId(request.clientRequestId());
        Map<String, String> fields = cleanFields(game.getRules(), "MATCH", request.fields());
        if (!fields.isEmpty()) match.setFields(fields);
        matches.save(match);
        access.changed(league);
        return view(league, match, userId);
    }

    /** La quedada de hoy: si no existe se crea, y la primera partida avisa a los demás miembros. */
    BoardNight tonight(Long leagueId, Long userId) {
        LocalDate today = access.today();
        return nights.findByLeagueIdAndPlayedOn(leagueId, today).orElseGet(() -> {
            if (nights.createIfMissing(leagueId, today, userId) == 1) {
                events.publishEvent(new ScoreDayStartedEvent(leagueId, userId));
            }
            return nights.findByLeagueIdAndPlayedOn(leagueId, today).orElseThrow();
        });
    }

    /** La quedada de hoy con su fila bloqueada: dos partidas creadas a la vez no comparten número. */
    private BoardNight lockedTonight(Long leagueId, Long userId) {
        return nights.findWithLockById(tonight(leagueId, userId).getId()).orElseThrow();
    }

    /** Crea la partida con sus lados; la usan también la revancha y los torneos, con la quedada bloqueada. */
    BoardMatch start(League league, BoardGame game, BoardNight night, List<List<Long>> wantedSides,
                     List<String> sideNames, Long userId, Integer tournamentRound) {
        Long leagueId = league.getId();
        if (tournamentRound == null
                && matches.countByNightIdAndTournamentRoundIsNull(night.getId()) >= MAX_MATCHES_PER_NIGHT) throw BusinessException.badRequest("Demasiadas partidas en un día");
        List<List<Long>> sideList = sidesFor(game, cleanSides(leagueId, wantedSides));
        BoardMatch match = matches.save(BoardMatch.builder().leagueId(leagueId).nightId(night.getId())
                .gameId(game.getId()).number(matches.lastNumber(night.getId()) + 1).sheet(game.getSheet())
                .rules(game.getRules() == null ? Rules.empty() : game.getRules()).watchToken(newToken())
                .createdByUserId(userId).startedAt(access.now()).tournamentRound(tournamentRound).build());
        for (int seat = 0; seat < sideList.size(); seat++) {
            String name = sideNames != null && seat < sideNames.size() ? BoardAccess.clean(sideNames.get(seat)) : "";
            BoardMatchSide side = sides.save(BoardMatchSide.builder().matchId(match.getId()).seat(seat)
                    .name(name.isEmpty() ? null : name).build());
            for (Long playerId : sideList.get(seat)) {
                sidePlayers.save(new BoardSidePlayer(side.getId(), playerId, leagueId));
            }
        }
        return match;
    }

    /** Lados pedidos, comprobando que los jugadores son de la liga y que nadie está en dos lados. */
    private List<List<Long>> cleanSides(Long leagueId, List<List<Long>> wanted) {
        if (wanted == null) throw BusinessException.badRequest("Elige quién juega");
        List<List<Long>> list = wanted.stream().filter(Objects::nonNull)
                .map(side -> side.stream().filter(Objects::nonNull).distinct().toList())
                .filter(side -> !side.isEmpty()).toList();
        if (list.isEmpty()) throw BusinessException.badRequest("Elige quién juega");
        if (list.size() > MAX_SIDES) throw BusinessException.badRequest("Máximo " + MAX_SIDES + " lados");
        Set<Long> seen = new HashSet<>();
        for (List<Long> side : list) {
            for (Long id : side) {
                if (!seen.add(id)) throw BusinessException.badRequest("Un jugador no puede estar en dos lados");
            }
        }
        if (seen.size() > MAX_MATCH_PLAYERS) throw BusinessException.badRequest("Máximo " + MAX_MATCH_PLAYERS + " jugadores");
        Set<Long> roster = views.players(leagueId).keySet();
        if (!roster.containsAll(seen)) throw BusinessException.badRequest("Jugador no válido");
        return list;
    }

    /** En un cooperativo todos son un solo lado; en los demás hace falta al menos dos lados, salvo en los de puntos. */
    private static List<List<Long>> sidesFor(BoardGame game, List<List<Long>> list) {
        if (BoardRules.COOP.equals(game.getSheet())) {
            return List.of(list.stream().flatMap(List::stream).toList());
        }
        boolean solitaire = BoardRules.FINAL.equals(game.getSheet()) || BoardRules.ROUND_POINTS.equals(game.getSheet());
        if (list.size() < 2 && !solitaire) throw BusinessException.badRequest("Hacen falta al menos dos jugadores o equipos");
        return list;
    }

    private String newToken() {
        for (int attempt = 0; attempt < 10; attempt++) {
            StringBuilder token = new StringBuilder();
            for (int i = 0; i < 24; i++) token.append(TOKEN_ALPHABET.charAt(RANDOM.nextInt(TOKEN_ALPHABET.length())));
            if (matches.findByWatchToken(token.toString()).isEmpty()) return token.toString();
        }
        throw BusinessException.conflict("No se pudo crear la partida, inténtalo de nuevo");
    }

    // ---- Ver ----

    @Transactional(readOnly = true)
    public BoardDTO.Match get(String email, Long leagueId, Long matchId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        return view(league, matchOf(leagueId, matchId), userId);
    }

    BoardMatch matchOf(Long leagueId, Long matchId) {
        return matches.findById(matchId).filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.notFound("Partida no encontrada"));
    }

    private BoardMatch locked(Long leagueId, Long matchId) {
        return matches.findWithLockById(matchId).filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.notFound("Partida no encontrada"));
    }

    /** En una eliminatoria, con la ronda siguiente ya emparejada, el resultado de una anterior no se cambia. */
    private boolean decided(BoardMatch match, BoardNight night) {
        return match.getTournamentRound() != null && night != null
                && BoardNight.FORMAT_KNOCKOUT.equals(night.getFormat())
                && matches.existsByNightIdAndTournamentRoundGreaterThan(night.getId(), match.getTournamentRound());
    }

    /**
     * Un torneo puede seguir otro día: hasta emparejar la ronda siguiente, un resultado mal puesto o una
     * eliminatoria empatada los corrige cualquiera de quienes lo juegan, mientras el torneo siga abierto.
     */
    private boolean fixableInMyTournament(BoardMatch match, BoardNight night, BoardViews.MatchData data, Long userId) {
        if (match.getTournamentRound() == null || night == null || night.getFormat() == null
                || night.getPlayedOn().isBefore(access.today().minusDays(BoardLeagueService.TOURNAMENT_DAYS))
                || matches.existsByNightIdAndTournamentRoundGreaterThan(night.getId(), match.getTournamentRound())) return false;
        List<Long> playing = nightPlayers.findByNightIdIn(List.of(night.getId())).stream()
                .filter(BoardNightPlayer::isInTournament).map(BoardNightPlayer::getPlayerId).toList();
        Map<Long, ScoreTrackerPlayer> roster = views.players(match.getLeagueId());
        return playing.stream().anyMatch(id -> roster.containsKey(id) && userId.equals(roster.get(id).getUserId()))
                && !finishedWith(match, night, data, playing.size());
    }

    /** Si el torneo ha acabado, siendo esta partida de la última ronda emparejada. */
    private boolean finishedWith(BoardMatch match, BoardNight night, BoardViews.MatchData data, int players) {
        int rounds = BoardNight.FORMAT_LEAGUE.equals(night.getFormat())
                ? BoardTournamentService.roundRobinRounds(players) : BoardTournamentService.swissRounds(players);
        if (match.getTournamentRound() < rounds) return false;
        // La última ronda de una eliminatoria es la final: empatada, aún no la ha ganado nadie.
        if (BoardNight.FORMAT_KNOCKOUT.equals(night.getFormat())
                && data.sides().stream().map(BoardMatchSide::getPlacement).distinct().count() == 1) return false;
        return matches.findByNightIdOrderByIdAsc(night.getId()).stream()
                .noneMatch(other -> other.getTournamentRound() != null && other.isPlaying());
    }

    /** Con la quedada bloqueada: emparejar la ronda siguiente y cambiar un resultado no pueden cruzarse. */
    private void requireUndecided(BoardMatch match) {
        if (match.getTournamentRound() == null) return;
        if (decided(match, nights.findWithLockById(match.getNightId()).orElse(null))) {
            throw BusinessException.conflict("La ronda siguiente ya está emparejada: este resultado no se puede cambiar");
        }
    }

    BoardDTO.Match view(League league, BoardMatch match, Long userId) {
        BoardViews.MatchData data = views.load(match);
        BoardNight night = nights.findById(match.getNightId()).orElse(null);
        LocalDate day = night == null ? null : night.getPlayedOn();
        BoardGame game = games.findById(match.getGameId()).orElse(null);
        boolean admin = league.isAdmin(userId);
        boolean sameNight = day != null && !day.isBefore(access.today());
        return views.full(data, game, league.getName(), day, views.players(league.getId()), match.isPlaying(),
                !match.isPlaying() && (admin || sameNight || fixableInMyTournament(match, night, data, userId))
                        && !decided(match, night), match.isPlaying() || admin, true);
    }

    /** Hoja de solo lectura para quien mira sin cuenta: vale mientras se juega y hasta medio día después. */
    @Transactional(readOnly = true)
    public BoardDTO.Watch watch(String token) {
        BoardMatch match = token == null || token.length() > 32 ? null : matches.findByWatchToken(token).orElse(null);
        if (match == null || (!match.isPlaying() && match.getFinishedAt() != null
                && match.getFinishedAt().plus(WATCH_AFTER_FINISH).isBefore(access.now()))) {
            throw BusinessException.notFound("Esta partida ya no se puede ver");
        }
        League league = leagues.findById(match.getLeagueId()).orElseThrow(() -> BusinessException.notFound("Partida no encontrada"));
        BoardViews.MatchData data = views.load(match);
        LocalDate day = nights.findById(match.getNightId()).map(BoardNight::getPlayedOn).orElse(null);
        BoardGame game = games.findById(match.getGameId()).orElse(null);
        return new BoardDTO.Watch(views.full(data, game, league.getName(), day, views.players(league.getId()),
                false, false, false, false));
    }

    // ---- Apuntar ----

    @Transactional
    public BoardDTO.Match addEntry(String email, Long leagueId, Long matchId, BoardDTO.EntryRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch match = locked(leagueId, matchId);
        if (request.clientRequestId() != null
                && entries.findByMatchIdAndClientRequestId(matchId, request.clientRequestId()).isPresent()) {
            return view(league, match, userId);
        }
        requirePlaying(match);
        requireVersion(match, request.expectedVersion());
        List<BoardEntry> existing = entries.findByMatchIdOrderByNumberAscIdAsc(matchId);
        if (existing.size() >= MAX_ENTRIES) throw BusinessException.badRequest("La partida ha llegado al máximo de apuntes");
        BoardViews.MatchData before = views.load(match);
        if (BoardRules.singleShot(match.getSheet(), match.getRules()) && !existing.isEmpty()) {
            throw BusinessException.conflict("El resultado ya está apuntado: corrígelo en vez de añadir otro");
        }
        List<Value> cleaned = cleanValues(match, before.sideIds(), request.values());
        int number = existing.isEmpty() ? 1 : existing.getLast().getNumber() + 1;
        // La fila de la partida está bloqueada: un reintento con el mismo id ya se ha visto arriba.
        BoardEntry entry = entries.saveAndFlush(BoardEntry.builder().matchId(matchId).number(number)
                .note(note(request.note())).clientRequestId(request.clientRequestId()).createdByUserId(userId)
                .createdAt(access.now()).updatedAt(access.now()).build());
        saveValues(entry.getId(), cleaned);
        bump(match);
        autoFinish(match);
        access.changed(league);
        return view(league, match, userId);
    }

    @Transactional
    public BoardDTO.Match editEntry(String email, Long leagueId, Long matchId, Long entryId,
                                    BoardDTO.EntryRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch match = locked(leagueId, matchId);
        requirePlaying(match);
        requireVersion(match, request.expectedVersion());
        BoardEntry entry = entryOf(matchId, entryId);
        List<Value> cleaned = cleanValues(match, views.load(match).sideIds(), request.values());
        values.deleteByEntryId(entry.getId());
        values.flush();
        saveValues(entry.getId(), cleaned);
        entry.setNote(note(request.note()));
        entry.setUpdatedAt(access.now());
        entries.save(entry);
        bump(match);
        autoFinish(match);
        access.changed(league);
        return view(league, match, userId);
    }

    @Transactional
    public BoardDTO.Match deleteEntry(String email, Long leagueId, Long matchId, Long entryId, Integer expectedVersion) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch match = locked(leagueId, matchId);
        requirePlaying(match);
        requireVersion(match, expectedVersion);
        entries.delete(entryOf(matchId, entryId));
        entries.flush();
        bump(match);
        access.changed(league);
        return view(league, match, userId);
    }

    private BoardEntry entryOf(Long matchId, Long entryId) {
        return entries.findById(entryId).filter(found -> found.getMatchId().equals(matchId))
                .orElseThrow(() -> BusinessException.notFound("Apunte no encontrado"));
    }

    private static void requirePlaying(BoardMatch match) {
        if (!match.isPlaying()) throw BusinessException.conflict("La partida está terminada: reábrela para corregirla");
    }

    /**
     * Quien escribe dice qué versión de la partida tenía delante; si ya es otra, alguien ha cambiado la
     * hoja desde entonces y se rechaza (409) en vez de pisarlo. La aplicación la manda en todas las
     * escrituras; sin ella se deja pasar solo por las copias antiguas guardadas en el móvil, que aún no
     * la mandaban al apuntar, terminar o guardar los datos de la partida.
     */
    private static void requireVersion(BoardMatch match, Integer expected) {
        if (expected != null && expected != match.getVersion()) {
            throw BusinessException.conflict("Alguien ha cambiado la partida a la vez: revisa la hoja y vuelve a intentarlo");
        }
    }

    private void bump(BoardMatch match) {
        match.setVersion(match.getVersion() + 1);
        matches.saveAndFlush(match);
    }

    /** Las hojas de un solo apunte (ganador, resultado final, cooperativo) terminan la partida al apuntarlo. */
    private void autoFinish(BoardMatch match) {
        if (!BoardRules.singleShot(match.getSheet(), match.getRules())) return;
        BoardViews.MatchData data = views.load(match);
        // Con los puntos de liga a mano, la partida espera a que alguien los reparta. En solitario no hay puntos.
        boolean solo = data.sideIds().size() == 1 && !BoardRules.COOP.equals(match.getSheet());
        if ("MANUAL".equals(match.getRules().system()) && !solo) return;
        if (data.outcome().state().finished()) results.finish(data, Map.of(), access.now());
    }

    private List<Value> cleanValues(BoardMatch match, List<Long> sideIds, List<Value> wanted) {
        if (wanted == null || wanted.isEmpty()) throw BusinessException.badRequest("Apunta algo");
        Set<String> roundKeys = match.getRules().fieldList().stream().filter(field -> "ROUND".equals(field.scope()))
                .map(Field::key).collect(Collectors.toSet());
        Map<Long, Value> bySide = new LinkedHashMap<>();
        for (Value value : wanted) {
            if (value == null || !sideIds.contains(value.sideId())) throw BusinessException.badRequest("Jugador no válido");
            if (value.points() != null && Math.abs(value.points()) > MAX_POINTS) {
                throw BusinessException.badRequest("Puntuación fuera de rango");
            }
            Map<String, Long> extras = null;
            if (value.extras() != null && !value.extras().isEmpty()) {
                extras = new LinkedHashMap<>();
                for (Map.Entry<String, Long> extra : value.extras().entrySet()) {
                    if (!roundKeys.contains(extra.getKey())) throw BusinessException.badRequest("Dato extra no válido");
                    if (extra.getValue() == null || extra.getValue() == 0) continue;
                    if (Math.abs(extra.getValue()) > 1000) throw BusinessException.badRequest(label(match, extra.getKey()) + ": entre -1000 y 1000");
                    extras.put(extra.getKey(), extra.getValue());
                }
                if (extras.isEmpty()) extras = null;
            }
            if (bySide.put(value.sideId(), new Value(value.sideId(), value.points(), value.won(), extras)) != null) {
                throw BusinessException.badRequest("Un jugador aparece dos veces");
            }
        }
        boolean anything = bySide.values().stream().anyMatch(value -> value.points() != null || value.won()
                || value.extras() != null);
        if (!anything && !BoardRules.COOP.equals(match.getSheet())) throw BusinessException.badRequest("Apunta algo");
        return List.copyOf(bySide.values());
    }

    private static String label(BoardMatch match, String key) {
        return match.getRules().fieldList().stream().filter(field -> key.equals(field.key())).map(Field::label)
                .findFirst().orElse(key);
    }

    private void saveValues(Long entryId, List<Value> list) {
        for (Value value : list) {
            values.save(BoardEntryValue.builder().entryId(entryId).sideId(value.sideId()).points(value.points())
                    .won(value.won()).extras(value.extras()).build());
        }
        values.flush();
    }

    private static String note(String note) {
        String clean = BoardAccess.clean(note);
        return clean.isEmpty() ? null : clean;
    }

    // ---- Datos extra y lados ----

    @Transactional
    public BoardDTO.Match setFields(String email, Long leagueId, Long matchId, BoardDTO.FieldsRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch match = locked(leagueId, matchId);
        if (!match.isPlaying() && !league.isAdmin(userId)) requirePlaying(match);
        requireVersion(match, request.expectedVersion());
        if (request.fields() != null) match.setFields(cleanFields(match.getRules(), "MATCH", request.fields()));
        if (request.sideFields() != null) {
            Map<Long, BoardMatchSide> byId = sides.findByMatchIdOrderBySeatAsc(matchId).stream()
                    .collect(Collectors.toMap(BoardMatchSide::getId, side -> side));
            request.sideFields().forEach((sideId, fields) -> {
                BoardMatchSide side = byId.get(sideId);
                if (side == null) throw BusinessException.badRequest("Jugador no válido");
                side.setFields(cleanSideFields(match, side, fields));
                sides.save(side);
            });
        }
        bump(match);
        access.changed(league);
        return view(league, match, userId);
    }

    /**
     * En un cooperativo solo hay un lado, pero cada uno lleva lo suyo (su rol, su héroe): esos datos van con la clave
     * {@code dato#jugador}. Los de antes, uno para todo el grupo, siguen valiendo.
     */
    private Map<String, String> cleanSideFields(BoardMatch match, BoardMatchSide side, Map<String, String> wanted) {
        if (wanted == null || !BoardRules.COOP.equals(match.getSheet())) {
            return cleanFields(match.getRules(), "PLAYER", wanted);
        }
        Set<String> players = sidePlayers.findBySideIdIn(List.of(side.getId())).stream()
                .map(player -> PLAYER_MARK + player.getPlayerId()).collect(Collectors.toSet());
        Map<String, Map<String, String>> byPlayer = new HashMap<>();
        wanted.forEach((key, value) -> {
            int at = key.lastIndexOf(PLAYER_MARK);
            String player = at < 0 ? "" : key.substring(at);
            // De quien ya no está en la partida no se guarda nada.
            if (at >= 0 && !players.contains(player)) return;
            byPlayer.computeIfAbsent(player, id -> new HashMap<>()).put(at < 0 ? key : key.substring(0, at), value);
        });
        Map<String, String> result = new HashMap<>();
        byPlayer.forEach((player, own) -> cleanFields(match.getRules(), "PLAYER", own)
                .forEach((key, value) -> result.put(key + player, value)));
        return result;
    }

    /** Solo se guardan los datos extra que el juego tiene, con su tipo; los vacíos se quitan. */
    static Map<String, String> cleanFields(Rules rules, String scope, Map<String, String> wanted) {
        Map<String, String> result = new HashMap<>();
        if (wanted == null || wanted.isEmpty()) return result;
        Map<String, Field> known = (rules == null ? Rules.empty() : rules).fieldList().stream()
                .filter(field -> scope.equals(field.scope())).collect(Collectors.toMap(Field::key, field -> field));
        wanted.forEach((key, raw) -> {
            Field field = known.get(key);
            if (field == null) throw BusinessException.badRequest("Dato extra no válido");
            String value = BoardAccess.clean(raw);
            if (value.isEmpty()) return;
            if (value.length() > MAX_FIELD_LENGTH) value = value.substring(0, MAX_FIELD_LENGTH);
            if ("BOOL".equals(field.type()) && !Set.of("true", "false").contains(value)) {
                throw BusinessException.badRequest("Dato extra no válido");
            }
            if ("NUMBER".equals(field.type()) && !value.matches("-?\\d{1,9}([.,]\\d{1,3})?")) {
                throw BusinessException.badRequest(field.label() + " tiene que ser un número");
            }
            result.put(key, value);
        });
        return result;
    }

    /**
     * Rehace los lados (parejas o bandos) mientras no haya nada apuntado. Los bandos de un juego de un solo
     * resultado se saben al acabar: con la partida reabierta se cambian las personas y el resultado se queda.
     */
    @Transactional
    public BoardDTO.Match regroup(String email, Long leagueId, Long matchId, BoardDTO.SidesRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch match = locked(leagueId, matchId);
        requirePlaying(match);
        requireVersion(match, request.expectedVersion());
        boolean noted = entries.countByMatchId(matchId) > 0;
        if (noted && (!"FACTIONS".equals(match.getRules().teams()) || match.getTournamentRound() != null
                || !BoardRules.singleShot(match.getSheet(), match.getRules()))) {
            throw BusinessException.conflict("Ya hay algo apuntado: quítalo antes de cambiar los equipos");
        }
        BoardGame game = games.findById(match.getGameId()).orElseThrow(() -> BusinessException.badRequest("Juego no válido"));
        List<List<Long>> wanted = cleanSides(leagueId, request.sides());
        // Un cruce de torneo es uno contra uno y lo ha puesto el torneo: ni se juntan ni entra otro.
        if (match.getTournamentRound() != null) {
            Set<Long> paired = views.load(match).playersBySide().values().stream().flatMap(List::stream)
                    .collect(Collectors.toSet());
            if (wanted.stream().anyMatch(side -> side.size() != 1) || !paired.equals(wanted.stream()
                    .flatMap(List::stream).collect(Collectors.toSet()))) {
                throw BusinessException.conflict("Es de un torneo: los emparejamientos no se cambian");
            }
        }
        List<List<Long>> sideList = sidesFor(game, wanted);
        List<BoardMatchSide> before = sides.findByMatchIdOrderBySeatAsc(matchId);
        if (noted) {
            // Lo apuntado va por bando: cada uno sigue siendo el mismo, en su orden, y solo cambia quién está en él.
            if (sideList.size() != before.size()) throw BusinessException.badRequest("Cada bando tiene que tener a alguien");
            sidePlayers.deleteAll(sidePlayers.findBySideIdIn(before.stream().map(BoardMatchSide::getId).toList()));
            sidePlayers.flush();
        } else {
            sides.deleteAll(before);
            sides.flush();
        }
        for (int seat = 0; seat < sideList.size(); seat++) {
            String name = request.sideNames() != null && seat < request.sideNames().size()
                    ? BoardAccess.clean(request.sideNames().get(seat)) : "";
            BoardMatchSide side = noted ? before.get(seat)
                    : BoardMatchSide.builder().matchId(matchId).seat(seat).build();
            if (!noted || request.sideNames() != null) side.setName(name.isEmpty() ? null : name);
            side = sides.save(side);
            for (Long playerId : sideList.get(seat)) sidePlayers.save(new BoardSidePlayer(side.getId(), playerId, leagueId));
        }
        sides.flush();
        bump(match);
        // Con el resultado ya puesto, guardar los bandos vuelve a cerrar la partida: si no, no contaría para nadie.
        if (noted) autoFinish(match);
        access.changed(league);
        return view(league, match, userId);
    }

    // ---- Terminar, reabrir, revancha, borrar ----

    @Transactional
    public BoardDTO.Match finish(String email, Long leagueId, Long matchId, BoardDTO.FinishRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch match = locked(leagueId, matchId);
        Map<Long, Integer> manual = request == null || request.placements() == null ? Map.of() : request.placements();
        if (!manual.isEmpty() && !league.isAdmin(userId)) {
            throw BusinessException.forbidden("Solo el administrador puede fijar los puestos a mano");
        }
        Long winner = request == null ? null : request.winner();
        if (!match.isPlaying() && manual.isEmpty() && winner == null) return view(league, match, userId);
        requireVersion(match, request == null ? null : request.expectedVersion());
        if (!match.isPlaying()) {
            // Desempatar una partida cerrada la cambia igual que reabrirla: lo hace quien puede reabrirla.
            if (winner != null) requireReopenable(league, match, night(match), userId);
            requireUndecided(match);
        }
        BoardViews.MatchData data = views.load(match);
        if (winner != null) {
            if (BoardRules.COOP.equals(match.getSheet()) || data.sideIds().size() < 2 || !data.sideIds().contains(winner)) {
                throw BusinessException.badRequest("Jugador no válido");
            }
            if (manual.isEmpty()) manual = BoardRules.wonBy(winner, data.outcome().state());
        }
        if (data.entries().isEmpty() && manual.isEmpty()) throw BusinessException.badRequest("Apunta algo antes de terminar");
        if (!data.sideIds().containsAll(manual.keySet())) throw BusinessException.badRequest("Jugador no válido");
        Map<Long, Integer> points = request == null || request.points() == null ? Map.of() : request.points();
        if (!points.keySet().stream().allMatch(data.sideIds()::contains)) throw BusinessException.badRequest("Jugador no válido");
        if (points.values().stream().anyMatch(Objects::isNull)) throw BusinessException.badRequest("Faltan los puntos de alguien");
        results.finish(data, manual, points, access.now());
        bump(match);
        access.changed(league);
        return view(league, match, userId);
    }

    @Transactional
    public BoardDTO.Match reopen(String email, Long leagueId, Long matchId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch match = locked(leagueId, matchId);
        if (match.isPlaying()) return view(league, match, userId);
        requireReopenable(league, match, night(match), userId);
        requireUndecided(match);
        results.clear(views.load(match), access.now());
        bump(match);
        access.changed(league);
        return view(league, match, userId);
    }

    /** Con la quedada bloqueada si es de un torneo: nadie empareja la ronda siguiente mientras se mira si se puede. */
    private BoardNight night(BoardMatch match) {
        return (match.getTournamentRound() == null ? nights.findById(match.getNightId())
                : nights.findWithLockById(match.getNightId())).orElse(null);
    }

    private void requireReopenable(League league, BoardMatch match, BoardNight night, Long userId) {
        LocalDate day = night == null ? null : night.getPlayedOn();
        if (!league.isAdmin(userId) && (day == null || day.isBefore(access.today()))
                && !fixableInMyTournament(match, night, views.load(match), userId)) {
            throw BusinessException.forbidden("Solo el administrador reabre partidas de otros días");
        }
    }

    /** Revancha: el mismo juego con los mismos lados, en la quedada de hoy. Repetida con la misma clave, es la misma. */
    @Transactional
    public BoardDTO.Match rematch(String email, Long leagueId, Long matchId, UUID clientRequestId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch previous = matchOf(leagueId, matchId);
        BoardGame game = games.findById(previous.getGameId()).orElseThrow(() -> BusinessException.badRequest("Juego no válido"));
        BoardViews.MatchData data = views.load(previous);
        List<List<Long>> sideList = new ArrayList<>();
        List<String> names = new ArrayList<>();
        for (BoardMatchSide side : data.sides()) {
            List<Long> ids = data.playersBySide().getOrDefault(side.getId(), List.of());
            if (!ids.isEmpty()) {
                sideList.add(ids);
                names.add(side.getName());
            }
        }
        BoardNight night = lockedTonight(leagueId, userId);
        if (clientRequestId != null) {
            BoardMatch existing = matches.findByLeagueIdAndClientRequestId(leagueId, clientRequestId).orElse(null);
            if (existing != null) return view(league, existing, userId);
        }
        BoardMatch match = start(league, game, night, sideList, names, userId, null);
        match.setClientRequestId(clientRequestId);
        matches.save(match);
        access.changed(league);
        return view(league, match, userId);
    }

    /** Una partida en curso la quita cualquiera (se abandona); una terminada, solo el administrador. */
    @Transactional
    public void delete(String email, Long leagueId, Long matchId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardMatch match = locked(leagueId, matchId);
        if (!match.isPlaying() && !league.isAdmin(userId)) {
            throw BusinessException.forbidden("Solo el administrador borra partidas terminadas");
        }
        // Quitarla dejaría a los dos descansando, sin forma de volver a emparejarlos.
        if (match.getTournamentRound() != null) {
            throw BusinessException.conflict("Es de un torneo: corrige el resultado o cancela el torneo entero");
        }
        matches.delete(match);
        access.changed(league);
    }

    /** Nombres de los jugadores de la liga, para quien necesite resolverlos. */
    Map<Long, ScoreTrackerPlayer> roster(Long leagueId) {
        return views.players(leagueId);
    }

    Instant now() {
        return access.now();
    }
}
