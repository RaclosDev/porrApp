package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO;
import app.porrapp.dto.BoardDTO.Field;
import app.porrapp.dto.BoardDTO.Rules;
import app.porrapp.dto.BoardDTO.Template;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.BoardGame;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.model.BoardNight;
import app.porrapp.model.BoardNightPlayer;
import app.porrapp.model.BoardSidePlayer;
import app.porrapp.model.League;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.BoardEntryRepository;
import app.porrapp.repository.BoardGameRepository;
import app.porrapp.repository.BoardMatchRepository;
import app.porrapp.repository.BoardMatchSideRepository;
import app.porrapp.repository.BoardNightPlayerRepository;
import app.porrapp.repository.BoardNightRepository;
import app.porrapp.repository.BoardSidePlayerRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.ScoreTrackerPlayerRepository;
import app.porrapp.service.league.LeagueFactory;
import app.porrapp.service.league.LeagueMembershipService;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * La liga de juegos de mesa por fuera de las partidas: crearla, entrar, sus jugadores, sus juegos, las quedadas
 * programadas y la pantalla Mesa con lo que se está jugando.
 */
@Service
@RequiredArgsConstructor
public class BoardLeagueService {

    /** Días que un torneo a medias espera antes de cerrarse solo. */
    static final int TOURNAMENT_DAYS = 7;
    /** Lo que tiene quien reabre una partida de otro día para corregirla antes de que se cierre sola. */
    static final Duration REOPENED_MARGIN = Duration.ofHours(6);
    static final int MAX_LEAGUES_PER_OWNER = 30;
    static final int MAX_PLAYERS = 40;
    static final int MAX_GAMES = 60;
    static final int MAX_NAME = 40;
    static final int MAX_FIELDS = 12;
    private static final Set<String> SCOPES = Set.of("MATCH", "PLAYER", "ROUND");
    private static final Set<String> TYPES = Set.of("TEXT", "NUMBER", "BOOL", "CHOICE");
    private static final Set<String> ANSWERS = Set.of("YES", "NO", "MAYBE");

    private final BoardAccess access;
    private final BoardCatalog catalog;
    private final BoardViews views;
    private final BoardNights boardNights;
    private final BoardStatsService stats;
    private final BoardTournamentService tournaments;
    private final LeagueRepository leagues;
    private final UserAccountRepository users;
    private final MembershipRepository memberships;
    private final LeagueMembershipService membershipService;
    private final LeagueFactory leagueFactory;
    private final ScoreTrackerPlayerRepository players;
    private final BoardGameRepository games;
    private final BoardNightRepository nights;
    private final BoardNightPlayerRepository nightPlayers;
    private final BoardMatchRepository matches;
    private final BoardEntryRepository entries;
    private final BoardSidePlayerRepository sidePlayers;
    private final BoardMatchSideRepository sides;
    private final EntityManager entityManager;

    // ---- Ligas ----

    @Transactional(readOnly = true)
    public List<BoardDTO.Summary> mine(String email) {
        Long userId = access.userId(email);
        Set<Long> ids = memberships.findByUserId(userId).stream().map(m -> m.getId().getLeagueId())
                .collect(Collectors.toCollection(HashSet::new));
        if (ids.isEmpty()) return List.of();
        List<League> own = leagues.findAllById(ids).stream().filter(League::isScoreboard)
                .sorted(Comparator.comparing(League::getCreatedAt).reversed()).toList();
        if (own.isEmpty()) return List.of();
        Set<Long> leagueIds = own.stream().map(League::getId).collect(Collectors.toSet());
        Map<Long, Long> playerCounts = players.findByLeagueIdIn(leagueIds).stream()
                .collect(Collectors.groupingBy(ScoreTrackerPlayer::getLeagueId, Collectors.counting()));
        Map<Long, Long> matchCounts = counts(matches.countByLeague(leagueIds));
        Map<Long, Long> playing = counts(matches.countByLeagueAndStatus(leagueIds, BoardMatch.PLAYING));
        return own.stream().map(league -> new BoardDTO.Summary(league.getId(), league.getName(),
                league.isAdmin(userId), playerCounts.getOrDefault(league.getId(), 0L).intValue(),
                matchCounts.getOrDefault(league.getId(), 0L).intValue(),
                playing.getOrDefault(league.getId(), 0L).intValue())).toList();
    }

    private static Map<Long, Long> counts(List<Object[]> rows) {
        Map<Long, Long> map = new HashMap<>();
        for (Object[] row : rows) map.put((Long) row[0], ((Number) row[1]).longValue());
        return map;
    }

    /**
     * Crea la liga con quien la crea como primer jugador; los nombres que lleve la petición se suman detrás.
     * Repetirlo con la misma clave (doble toque o reintento) devuelve la liga ya creada.
     */
    @Transactional
    @CacheEvict(value = "userGroups", key = "#email")
    public BoardDTO.League create(String email, BoardDTO.CreateLeague request) {
        UserAccount owner = access.account(email);
        Long userId = owner.getId();
        // Una aplicación abierta desde antes de este cambio aún no manda la clave: crea como siempre.
        String key = request.creationKey() == null ? null : request.creationKey().toString();
        League existing = leagueFactory.repeated(owner, key, request.name(), League.KIND_SCOREBOARD).orElse(null);
        if (existing != null) return overview(existing, userId);
        long owned = leagues.findByAdminUserId(userId).stream().filter(League::isScoreboard).count();
        if (owned >= MAX_LEAGUES_PER_OWNER) throw BusinessException.badRequest("Has llegado al máximo de ligas de juegos");
        String name = BoardAccess.clean(request.name());
        if (name.isEmpty()) throw BusinessException.badRequest("Ponle nombre a la liga");
        List<String> names = new ArrayList<>();
        names.add(displayName(owner));
        if (request.players() != null) {
            request.players().stream().map(BoardAccess::clean).filter(n -> !n.isEmpty()).forEach(names::add);
        }
        if (names.size() > MAX_PLAYERS) throw BusinessException.badRequest("Máximo " + MAX_PLAYERS + " jugadores");
        if (names.stream().map(n -> n.toLowerCase(Locale.ROOT)).distinct().count() != names.size()) {
            throw BusinessException.badRequest("Los nombres de los jugadores no pueden repetirse");
        }
        League league = leagueFactory.create(owner, name, League.KIND_SCOREBOARD, key);
        for (int i = 0; i < names.size(); i++) {
            players.save(ScoreTrackerPlayer.builder().leagueId(league.getId()).name(names.get(i)).position(i)
                    .userId(i == 0 ? userId : null).createdForAccount(i == 0).build());
        }
        return overview(league, userId);
    }

    static String displayName(UserAccount account) {
        String name = BoardAccess.clean(account.getParticipantName());
        if (name.isEmpty()) name = BoardAccess.clean(account.getGoogleName());
        if (name.isEmpty()) name = "Jugador";
        return name.length() > MAX_NAME ? name.substring(0, MAX_NAME) : name;
    }

    @Transactional
    // El de dentro vacía antes de confirmar: otra lectura guardaría la lista con la liga que se deja.
    @CacheEvict(value = {"userGroups", "groupById", "groupByCode"}, allEntries = true)
    public void leave(String email, Long leagueId) {
        Long userId = access.userId(email);
        League league = access.visibleLocked(userId, leagueId);
        if (league.isAdmin(userId) && userId.equals(league.getAdminUserId())) {
            throw BusinessException.badRequest("Eres quien la creó: bórrala si ya no la quieres");
        }
        access.changed(league);
        membershipService.leave(leagueId, email);
    }

    // ---- Mesa ----

    @Transactional
    public BoardDTO.League overview(String email, Long leagueId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        if (sweep(league)) access.changed(league);
        return overview(league, userId);
    }

    /**
     * Lo que quedó de noches ya cerradas: una partida que sigue en curso de una anterior se termina con lo
     * apuntado y, si no tiene nada apuntado, se quita. Un torneo puede seguir otro día: el suyo no se toca hasta
     * pasada una semana, porque sin un cruce los dos rivales pasarían de ronda. Una reabierta tiene unas horas para
     * corregirse.
     *
     * @return si ha cambiado algo
     */
    boolean sweep(League league) {
        LocalDate day = boardNights.day(league.getId());
        List<BoardMatch> stale = matches.findStaleWithLock(league.getId(), day, day.minusDays(TOURNAMENT_DAYS), access.now().minus(REOPENED_MARGIN));
        boardNights.finish(stale);
        return !stale.isEmpty();
    }

    BoardDTO.League overview(League league, Long userId) {
        Long leagueId = league.getId();
        Map<Long, ScoreTrackerPlayer> roster = views.players(leagueId);
        Map<Long, Long> matchesByPlayer = sidePlayers.findByLeagueId(leagueId).stream()
                .collect(Collectors.groupingBy(BoardSidePlayer::getPlayerId, Collectors.counting()));
        Long me = roster.values().stream().filter(player -> userId.equals(player.getUserId()))
                .map(ScoreTrackerPlayer::getId).findFirst().orElse(null);
        Map<Long, String> avatars = new HashMap<>();
        users.findAllById(roster.values().stream().map(ScoreTrackerPlayer::getUserId).filter(Objects::nonNull).toList())
                .forEach(user -> avatars.put(user.getId(), user.getAvatarUrl()));
        List<BoardDTO.Player> playerViews = roster.values().stream().map(player -> new BoardDTO.Player(player.getId(),
                player.getName(), player.getUserId() != null, player.getId().equals(me),
                matchesByPlayer.getOrDefault(player.getId(), 0L).intValue(), player.getUserId(),
                avatars.get(player.getUserId()))).toList();
        List<BoardMatch> all = matches.findByLeagueIdOrderByIdAsc(leagueId);
        List<BoardGame> gameList = games.findByLeagueIdOrderByIdAsc(leagueId);
        Map<Long, BoardGame> gameById = gameList.stream().collect(Collectors.toMap(BoardGame::getId, Function.identity()));
        Map<Long, Integer> played = new HashMap<>();
        Map<Long, Instant> lastPlayed = new HashMap<>();
        for (BoardMatch match : all) {
            played.merge(match.getGameId(), 1, Integer::sum);
            lastPlayed.merge(match.getGameId(), match.getStartedAt(), (a, b) -> a.isAfter(b) ? a : b);
        }
        List<BoardDTO.Game> gameViews = gameList.stream()
                .map(game -> new BoardDTO.Game(game.getId(), game.getName(), game.getTemplateKey(), game.getSheet(),
                        game.getRules(), played.getOrDefault(game.getId(), 0), lastPlayed.get(game.getId()),
                        game.version()))
                .sorted(Comparator.comparing((BoardDTO.Game game) -> game.lastPlayedAt() == null ? Instant.EPOCH
                        : game.lastPlayedAt()).reversed().thenComparing(BoardDTO.Game::name))
                .toList();
        LocalDate today = boardNights.day(leagueId);
        BoardNight tonight = nights.findByLeagueIdAndPlayedOn(leagueId, today).orElse(null);
        List<BoardNight> upcoming = nights.findByLeagueIdAndPlayedOnGreaterThanOrderByPlayedOnAsc(leagueId, today);
        List<BoardMatch> playing = all.stream().filter(BoardMatch::isPlaying).toList();
        List<BoardMatch> tonightMatches = tonight == null ? List.of()
                : all.stream().filter(match -> match.getNightId().equals(tonight.getId())).toList();
        Set<BoardMatch> needed = new HashSet<>(playing);
        needed.addAll(tonightMatches);
        Map<Long, BoardViews.MatchData> data = views.loadAll(needed);
        Map<Long, LocalDate> nightDays = nights.findByIdIn(playing.stream().map(BoardMatch::getNightId).toList())
                .stream().collect(Collectors.toMap(BoardNight::getId, BoardNight::getPlayedOn));
        List<BoardDTO.MatchSummary> playingViews = playing.stream().map(match -> views.summary(data.get(match.getId()),
                BoardStatsService.gameName(gameById, match.getGameId()), nightDays.get(match.getNightId()))).toList();
        List<BoardNight> withAttendance = new ArrayList<>(upcoming);
        if (tonight != null) withAttendance.add(tonight);
        Map<Long, List<BoardDTO.Attendance>> attendance = withAttendance.isEmpty() ? Map.of()
                : nightPlayers.findByNightIdIn(withAttendance.stream().map(BoardNight::getId).toList()).stream()
                .collect(Collectors.groupingBy(BoardNightPlayer::getNightId, Collectors.mapping(
                        row -> new BoardDTO.Attendance(row.getPlayerId(), row.getAnswer()), Collectors.toList())));
        BoardDTO.NightView tonightView = tonight == null ? null : nightView(tonight, attendance,
                tonightMatches.stream().map(match -> views.summary(data.get(match.getId()),
                        BoardStatsService.gameName(gameById, match.getGameId()), today)).toList(), league, userId);
        List<BoardDTO.NightView> upcomingViews = upcoming.stream()
                .map(night -> nightView(night, attendance, List.of(), league, userId)).toList();
        return new BoardDTO.League(leagueId, league.getName(), league.getJoinCode(), league.isAdmin(userId), me,
                playerViews, gameViews, playingViews, tonightView, upcomingViews, stats.leader(league),
                BoardStatsService.season(access.today()), tournaments.open(leagueId).stream()
                .filter(night -> night.getPlayedOn().isBefore(today) || night.getClosedAt() != null)
                .map(night -> new BoardDTO.OpenTournament(night.getId(), night.getPlayedOn(),
                        BoardStatsService.gameName(gameById, night.getFormatGameId()))).toList(),
                canSayWho(league, userId, me == null ? null : roster.get(me), matchesByPlayer));
    }

    /** A quien administra no se le pregunta: es quien apunta a los demás, y puede juntar jugadores. */
    private static boolean canSayWho(League league, Long userId, ScoreTrackerPlayer mine, Map<Long, Long> matchesByPlayer) {
        return mine == null || mine.isCreatedForAccount() && !matchesByPlayer.containsKey(mine.getId())
                && !league.isAdmin(userId);
    }

    private static BoardDTO.NightView nightView(BoardNight night, Map<Long, List<BoardDTO.Attendance>> attendance,
                                                List<BoardDTO.MatchSummary> nightMatches, League league, Long userId) {
        return new BoardDTO.NightView(night.getId(), night.getPlayedOn(), night.getTitle(), night.isScheduled(),
                night.getFormat(), night.getFormatGameId(), attendance.getOrDefault(night.getId(), List.of()),
                nightMatches, mayDelete(league, night, userId),
                night.getClosedAt() != null, night.getClosedAt() == null && night.getAskedAt() != null);
    }

    // ---- Jugadores ----

    @Transactional
    public BoardDTO.League addPlayer(String email, Long leagueId, String name) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        String clean = playerName(name);
        List<ScoreTrackerPlayer> all = players.findByLeagueIdOrderByPositionAsc(leagueId);
        if (all.size() >= MAX_PLAYERS) throw BusinessException.badRequest("Máximo " + MAX_PLAYERS + " jugadores");
        if (all.stream().anyMatch(player -> player.getName().equalsIgnoreCase(clean))) {
            throw BusinessException.badRequest("Ya hay un jugador con ese nombre");
        }
        players.save(ScoreTrackerPlayer.builder().leagueId(leagueId).name(clean).position(all.size()).build());
        return changed(league, userId);
    }

    private static String playerName(String name) {
        String clean = BoardAccess.clean(name);
        if (clean.isEmpty()) throw BusinessException.badRequest("Escribe el nombre del jugador");
        return clean.length() > MAX_NAME ? clean.substring(0, MAX_NAME) : clean;
    }

    private ScoreTrackerPlayer playerOf(Long leagueId, Long playerId) {
        return players.findById(playerId).filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.badRequest("Jugador no válido"));
    }

    /** Cambia el nombre: lo hace el administrador o la persona que es ese jugador. */
    @Transactional
    public BoardDTO.League renamePlayer(String email, Long leagueId, Long playerId, String name) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        ScoreTrackerPlayer player = playerOf(leagueId, playerId);
        if (!league.isAdmin(userId) && !userId.equals(player.getUserId())) {
            throw BusinessException.forbidden("Solo el administrador o ese jugador pueden cambiarle el nombre");
        }
        String wanted = playerName(name);
        if (players.findByLeagueIdOrderByPositionAsc(leagueId).stream()
                .anyMatch(other -> !other.getId().equals(playerId) && other.getName().equalsIgnoreCase(wanted))) {
            throw BusinessException.badRequest("Ya hay un jugador con ese nombre");
        }
        player.setName(wanted);
        players.save(player);
        return changed(league, userId);
    }

    /** Quita un jugador apuntado por error: solo el administrador y solo si no ha jugado. */
    @Transactional
    public BoardDTO.League deletePlayer(String email, Long leagueId, Long playerId) {
        Long userId = access.userId(email);
        League league = access.administered(userId, leagueId);
        ScoreTrackerPlayer player = playerOf(leagueId, playerId);
        if (player.getUserId() != null) {
            throw BusinessException.conflict("Ese jugador es de una persona de la liga: no se puede quitar");
        }
        if (sidePlayers.existsByPlayerId(playerId)) {
            throw BusinessException.conflict("Ese jugador ya ha jugado: júntalo con otro en vez de quitarlo");
        }
        // Quien descansa aún no tiene partidas, pero sin él los emparejamientos dejarían de cuadrar.
        Set<Long> openNights = tournaments.open(leagueId).stream().map(BoardNight::getId).collect(Collectors.toSet());
        if (nightPlayers.findByPlayerId(playerId).stream()
                .anyMatch(row -> row.isInTournament() && openNights.contains(row.getNightId()))) {
            throw BusinessException.conflict("Ese jugador está en un torneo sin acabar: no se puede quitar");
        }
        players.delete(player);
        players.flush();
        return changed(league, userId);
    }

    /** Junta dos jugadores que eran la misma persona: las partidas de uno pasan al otro. */
    @Transactional
    public BoardDTO.League mergePlayer(String email, Long leagueId, Long playerId, Long intoPlayerId) {
        Long userId = access.userId(email);
        League league = access.administered(userId, leagueId);
        if (playerId.equals(intoPlayerId)) throw BusinessException.badRequest("Elige otro jugador");
        ScoreTrackerPlayer source = playerOf(leagueId, playerId);
        ScoreTrackerPlayer target = playerOf(leagueId, intoPlayerId);
        if (source.getUserId() != null && target.getUserId() != null) {
            throw BusinessException.conflict("Los dos jugadores son de personas distintas");
        }
        requireNoSharedMatch(playerId, intoPlayerId);
        List<BoardSidePlayer> moved = sidePlayers.findByPlayerId(playerId);
        // Aunque aún no se hayan cruzado: con uno menos, los emparejamientos del torneo dejarían de cuadrar.
        Set<Long> targetTournaments = tournamentNights(intoPlayerId);
        if (tournamentNights(playerId).stream().anyMatch(targetTournaments::contains)) {
            throw BusinessException.conflict("Los dos juegan el mismo torneo: no son la misma persona");
        }
        sidePlayers.deleteAll(moved);
        sidePlayers.flush();
        moved.forEach(row -> sidePlayers.save(new BoardSidePlayer(row.getSideId(), intoPlayerId, leagueId)));
        moveSideFields(moved, playerId, intoPlayerId);
        moveNights(playerId, intoPlayerId);
        Long account = source.getUserId();
        players.delete(source);
        players.flush();
        if (account != null) {
            target.setUserId(account);
            players.save(target);
        }
        return changed(league, userId);
    }

    /** Lo que cada uno llevaba en los cooperativos (su rol, su héroe) va con el número del jugador: pasa al que queda. */
    private void moveSideFields(List<BoardSidePlayer> moved, Long playerId, Long intoPlayerId) {
        String mark = BoardMatchService.PLAYER_MARK + playerId;
        for (BoardMatchSide side : sides.findAllById(moved.stream().map(BoardSidePlayer::getSideId).toList())) {
            if (side.getFields().keySet().stream().noneMatch(key -> key.endsWith(mark))) continue;
            Map<String, String> fields = new HashMap<>();
            side.getFields().forEach((key, value) -> fields.put(!key.endsWith(mark) ? key
                    : key.substring(0, key.length() - mark.length()) + BoardMatchService.PLAYER_MARK + intoPlayerId, value));
            side.setFields(fields);
            sides.save(side);
        }
    }

    /** Dos jugadores de una misma partida no son la misma persona. */
    private void requireNoSharedMatch(Long onePlayerId, Long otherPlayerId) {
        if (!java.util.Collections.disjoint(matchesOf(onePlayerId), matchesOf(otherPlayerId))) {
            throw BusinessException.conflict("Los dos jugaron la misma partida: no son la misma persona");
        }
    }

    private Set<Long> matchesOf(Long playerId) {
        return matchesOfSides(sidePlayers.findByPlayerId(playerId).stream().map(BoardSidePlayer::getSideId)
                .collect(Collectors.toSet()));
    }

    private Set<Long> tournamentNights(Long playerId) {
        return nightPlayers.findByPlayerId(playerId).stream().filter(BoardNightPlayer::isInTournament)
                .map(BoardNightPlayer::getNightId).collect(Collectors.toSet());
    }

    /** Pasa a otro jugador las quedadas de uno: si jugaba el torneo de alguna, el que queda ocupa su sitio. */
    private void moveNights(Long playerId, Long intoPlayerId) {
        List<BoardNightPlayer> answers = nightPlayers.findByPlayerId(playerId);
        Map<Long, BoardNightPlayer> targetNights = nightPlayers.findByPlayerId(intoPlayerId).stream()
                .collect(Collectors.toMap(BoardNightPlayer::getNightId, Function.identity()));
        nightPlayers.deleteAll(answers);
        nightPlayers.flush();
        answers.stream().filter(row -> row.isInTournament() && targetNights.containsKey(row.getNightId()))
                .forEach(row -> targetNights.get(row.getNightId()).setInTournament(true));
        answers.stream().filter(row -> !targetNights.containsKey(row.getNightId()))
                .forEach(row -> nightPlayers.save(new BoardNightPlayer(row.getNightId(), intoPlayerId, row.getAnswer(),
                        row.isInTournament())));
    }

    private Set<Long> matchesOfSides(Set<Long> sideIds) {
        if (sideIds.isEmpty()) return Set.of();
        return sides.findAllById(sideIds).stream().map(BoardMatchSide::getMatchId).collect(Collectors.toSet());
    }

    /**
     * El usuario dice cuál de los jugadores es él. Solo uno por liga y nadie le quita el suyo a otro; el que se
     * creó al entrar y nunca ha jugado sobra y se quita, pero su plaza en las quedadas y torneos pasa al nuevo. Uno
     * apuntado a mano se queda en la liga, sin cuenta.
     */
    @Transactional
    public BoardDTO.League claimPlayer(String email, Long leagueId, Long playerId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        ScoreTrackerPlayer target = players.findWithLockById(playerId)
                .filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.badRequest("Jugador no válido"));
        if (target.getUserId() != null && !target.getUserId().equals(userId)) {
            throw BusinessException.conflict("Ese jugador ya es de otra persona");
        }
        if (userId.equals(target.getUserId())) {
            // «Soy nuevo»: ya no se le vuelve a preguntar.
            target.setCreatedForAccount(false);
            players.save(target);
            return overview(league, userId);
        }
        players.findByLeagueIdAndUserId(leagueId, userId).ifPresent(previous -> {
            requireNoSharedMatch(previous.getId(), playerId);
            previous.setUserId(null);
            players.saveAndFlush(previous);
            if (previous.isCreatedForAccount() && !sidePlayers.existsByPlayerId(previous.getId())) {
                // Sin partidas también se puede estar en un torneo: es quien descansa en la primera ronda.
                Set<Long> taken = tournamentNights(playerId);
                taken.retainAll(tournamentNights(previous.getId()));
                if (!taken.isEmpty() && tournaments.open(leagueId).stream().map(BoardNight::getId).anyMatch(taken::contains)) {
                    throw BusinessException.conflict("Ese jugador y el tuyo juegan el mismo torneo: no son la misma persona");
                }
                moveNights(previous.getId(), playerId);
                players.delete(previous);
                players.flush();
            }
        });
        target.setUserId(userId);
        target.setCreatedForAccount(false);
        players.save(target);
        return changed(league, userId);
    }

    // ---- Juegos ----

    public List<Template> catalog(String query) {
        return query == null || query.isBlank() ? catalog.all() : catalog.search(query, 40);
    }

    /** Añade un juego a la liga desde el catálogo (retocable) o propio. Cualquier miembro puede. */
    @Transactional
    public BoardDTO.Game addGame(String email, Long leagueId, BoardDTO.GameRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        if (games.countByLeagueId(leagueId) >= MAX_GAMES) throw BusinessException.badRequest("Máximo " + MAX_GAMES + " juegos");
        Template template = catalog.find(request.templateKey()).orElse(null);
        if (request.templateKey() != null && template == null) throw BusinessException.badRequest("Juego no válido");
        String name = gameName(request.name(), template == null ? null : template.name());
        String sheet = request.sheet() != null ? request.sheet() : template != null ? template.sheet() : null;
        Rules rules = request.rules() != null ? request.rules() : template != null ? template.rules() : Rules.empty();
        ensureFreeName(leagueId, name, null);
        BoardGame game = games.save(BoardGame.builder().leagueId(leagueId).name(name)
                .templateKey(template == null ? null : template.key()).sheet(validSheet(sheet))
                .rules(withFairPoints(sheet, validRules(rules))).build());
        access.changed(league);
        return new BoardDTO.Game(game.getId(), game.getName(), game.getTemplateKey(), game.getSheet(),
                game.getRules(), 0, null, game.version());
    }

    /**
     * Cambia el nombre, la hoja o las reglas: vale para las partidas nuevas, las jugadas no cambian. Si otro lo ha
     * cambiado desde que se abrió, se rechaza (409) en vez de pisar lo suyo.
     */
    @Transactional
    public BoardDTO.League updateGame(String email, Long leagueId, Long gameId, BoardDTO.GameRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardGame game = games.findWithLockById(gameId).filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.badRequest("Juego no válido"));
        if (request.expectedVersion() != null && request.expectedVersion() != game.version()) {
            throw BusinessException.conflict("Alguien ha cambiado este juego a la vez: revísalo y vuelve a intentarlo");
        }
        if (request.name() != null) {
            String name = gameName(request.name(), null);
            ensureFreeName(leagueId, name, gameId);
            game.setName(name);
        }
        String sheet = request.sheet() != null ? validSheet(request.sheet()) : game.getSheet();
        Rules old = game.getRules() == null ? Rules.empty() : game.getRules();
        Rules rules = request.rules() != null ? validRules(request.rules()) : old;
        // Las rondas que faltan saldrían con otra hoja: ni se podrían comparar ni, a veces, emparejar.
        if (!sheet.equals(game.getSheet()) || !Objects.equals(rules.mode(), old.mode())) requireNoTournament(game);
        game.setSheet(sheet);
        game.setRules(withFairPoints(sheet, rules));
        games.save(game);
        return changed(league, userId);
    }

    /** Borra un juego y sus partidas: solo el administrador. */
    @Transactional
    public BoardDTO.League deleteGame(String email, Long leagueId, Long gameId) {
        Long userId = access.userId(email);
        League league = access.administered(userId, leagueId);
        BoardGame game = gameOf(leagueId, gameId);
        requireNoTournament(game);
        tournaments.removeOf(game);
        games.delete(game);
        games.flush();
        return changed(league, userId);
    }

    private void requireNoTournament(BoardGame game) {
        if (tournaments.open(game.getLeagueId()).stream().anyMatch(night -> game.getId().equals(night.getFormatGameId()))) {
            throw BusinessException.conflict("Hay un torneo de este juego en marcha: terminadlo o canceladlo antes");
        }
    }

    BoardGame gameOf(Long leagueId, Long gameId) {
        return games.findById(gameId).filter(game -> game.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.badRequest("Juego no válido"));
    }

    private void ensureFreeName(Long leagueId, String name, Long except) {
        if (games.findByLeagueIdOrderByIdAsc(leagueId).stream()
                .anyMatch(game -> !game.getId().equals(except) && game.getName().equalsIgnoreCase(name))) {
            throw BusinessException.badRequest("Ya hay un juego con ese nombre");
        }
    }

    private static String gameName(String wanted, String fallback) {
        String name = BoardAccess.clean(wanted);
        if (name.isEmpty()) name = BoardAccess.clean(fallback);
        if (name.isEmpty()) throw BusinessException.badRequest("Ponle nombre al juego");
        return name.length() > 60 ? name.substring(0, 60) : name;
    }

    static String validSheet(String sheet) {
        if (sheet == null || !BoardRules.SHEETS.contains(sheet)) throw BusinessException.badRequest("Elige cómo se apunta");
        return sheet;
    }

    /** Si gana quien menos suma, sus puntos no sirven de puntos de liga: se guarda con el reparto por defecto. */
    static Rules withFairPoints(String sheet, Rules rules) {
        if (!"GAME".equals(rules.system()) || BoardRules.gamePointsRankWell(sheet, rules)) return rules;
        return new Rules(rules.direction(), rules.teams(), rules.target(), rules.atTarget(), rules.rounds(),
                rules.setPoints(), rules.leaguePoints(), rules.drawPoints(), rules.fields(), null,
                rules.attendancePoint(), rules.weight(), rules.mode(), rules.start());
    }

    /** Reglas dentro de límites razonables: nada de objetivos negativos ni listas enormes. */
    static Rules validRules(Rules rules) {
        if (rules == null) return Rules.empty();
        if (rules.direction() != null && !Set.of("HIGH", "LOW").contains(rules.direction())) throw invalid();
        if (rules.teams() != null && !Set.of("SOLO", "TEAMS", "FACTIONS").contains(rules.teams())) throw invalid();
        if (rules.atTarget() != null && !Set.of("WIN", "ALONE", "OUT").contains(rules.atTarget())) throw invalid();
        if (rules.target() != null && (rules.target() < 1 || rules.target() > 1_000_000)) throw invalid();
        if (rules.rounds() != null && (rules.rounds() < 1 || rules.rounds() > 500)) throw invalid();
        if (rules.setPoints() != null && (rules.setPoints() < 1 || rules.setPoints() > 100_000)) throw invalid();
        if (rules.leaguePoints() != null && (rules.leaguePoints().size() > 20
                || rules.leaguePoints().stream().anyMatch(p -> p == null || p < 0 || p > 100))) throw invalid();
        if (rules.drawPoints() != null && (rules.drawPoints() < 0 || rules.drawPoints() > 100)) throw invalid();
        if (rules.leagueSystem() != null && !Rules.SYSTEMS.contains(rules.leagueSystem())) throw invalid();
        if (rules.weight() != null && (rules.weight() < 1 || rules.weight() > 5)) throw invalid();
        if (rules.mode() != null && !Rules.MODES.contains(rules.mode())) throw invalid();
        if (rules.start() != null && (rules.start() < 1 || rules.start() > 1_000_000)) throw invalid();
        List<Field> fields = rules.fieldList();
        if (fields.size() > MAX_FIELDS) throw BusinessException.badRequest("Máximo " + MAX_FIELDS + " datos extra");
        Set<String> keys = new HashSet<>();
        for (Field field : fields) {
            if (!SCOPES.contains(field.scope()) || !TYPES.contains(field.type()) || !keys.add(field.key())) throw invalid();
            if ("ROUND".equals(field.scope()) && !"NUMBER".equals(field.type())) throw invalid();
            if (field.options() != null && field.options().size() > 30) throw invalid();
        }
        return rules;
    }

    private static BusinessException invalid() {
        return BusinessException.badRequest("Reglas del juego no válidas");
    }

    // ---- Quedadas programadas ----

    /** Programa una quedada con su asistencia («¿vienes?»), como un torneo de póker. */
    @Transactional
    public BoardDTO.League scheduleNight(String email, Long leagueId, BoardDTO.NightRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        LocalDate day = request.playedOn();
        if (day.isBefore(access.today())) throw BusinessException.badRequest("Elige hoy o un día que no haya pasado");
        if (day.isAfter(access.today().plusYears(1))) throw BusinessException.badRequest("Elige un día de este año");
        BoardNight night = nights.findByLeagueIdAndPlayedOn(leagueId, day).orElseGet(() -> BoardNight.builder()
                .leagueId(leagueId).playedOn(day).createdByUserId(userId).build());
        String title = BoardAccess.clean(request.title());
        if (night.isScheduled() && !userId.equals(night.getCreatedByUserId())) {
            throw BusinessException.conflict("Ese día ya hay una quedada"
                    + (night.getTitle() == null ? "" : ": " + night.getTitle()));
        }
        // Una quedada que solo existía por haber jugado ese día pasa a ser de quien la programa.
        if (!night.isScheduled()) night.setCreatedByUserId(userId);
        night.setScheduled(true);
        night.setTitle(title.isEmpty() ? null : title);
        nights.save(night);
        return changed(league, userId);
    }

    /** Cada uno dice si viene; el administrador puede contestar por cualquiera. */
    @Transactional
    public BoardDTO.League answerNight(String email, Long leagueId, Long nightId, BoardDTO.AnswerRequest request) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardNight night = nightOf(leagueId, nightId);
        ScoreTrackerPlayer player = playerOf(leagueId, request.playerId());
        if (!league.isAdmin(userId) && !userId.equals(player.getUserId()) && player.getUserId() != null) {
            throw BusinessException.forbidden("Solo puedes contestar por ti o por quien no tiene cuenta");
        }
        if (!ANSWERS.contains(request.answer())) throw BusinessException.badRequest("Respuesta no válida");
        BoardNightPlayer row = nightPlayers.findById(new BoardNightPlayer.Key(night.getId(), player.getId()))
                .orElseGet(() -> new BoardNightPlayer(night.getId(), player.getId(), null));
        row.setAnswer(request.answer());
        nightPlayers.save(row);
        return changed(league, userId);
    }

    /** Quita una quedada programada que no tiene partidas. */
    @Transactional
    public BoardDTO.League deleteNight(String email, Long leagueId, Long nightId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardNight night = nightOf(leagueId, nightId);
        if (!mayDelete(league, night, userId)) {
            throw BusinessException.forbidden("Solo quien la programó o el administrador pueden quitarla");
        }
        if (matches.countByNightId(nightId) > 0) throw BusinessException.conflict("La quedada ya tiene partidas");
        nights.delete(night);
        return changed(league, userId);
    }

    /** Se acabó por hoy: cualquiera de la liga termina la noche, con sus partidas a medias como estén. */
    @Transactional
    public BoardDTO.League closeNight(String email, Long leagueId, Long nightId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardNight night = nightOf(leagueId, nightId);
        if (night.getClosedAt() != null) return overview(league, userId);
        if (matches.countByNightId(nightId) == 0) throw BusinessException.conflict("Aún no se ha jugado nada");
        boardNights.close(night);
        return changed(league, userId);
    }

    /** «Seguimos»: la noche sigue abierta aunque llevara horas sin apuntes. */
    @Transactional
    public BoardDTO.League continueNight(String email, Long leagueId, Long nightId) {
        Long userId = access.userId(email);
        League league = access.visible(userId, leagueId);
        BoardNight night = nightOf(leagueId, nightId);
        boardNights.touched(nightId);
        entityManager.refresh(night);
        return changed(league, userId);
    }

    private BoardNight nightOf(Long leagueId, Long nightId) {
        return nights.findById(nightId).filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.notFound("Quedada no encontrada"));
    }

    private static boolean mayDelete(League league, BoardNight night, Long userId) {
        return league.isAdmin(userId) || userId.equals(night.getCreatedByUserId());
    }

    private BoardDTO.League changed(League league, Long userId) {
        access.changed(league);
        return overview(league, userId);
    }
}
