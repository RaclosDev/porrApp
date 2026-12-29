package app.porrapp.service.league;

import app.porrapp.dto.PokerDTO.*;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.LeaguePlan;
import app.porrapp.model.PokerSession;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PokerSessionRepository;
import app.porrapp.repository.ScoreTrackerPlayerRepository;
import app.porrapp.repository.UserAccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class PokerLeagueService {
    private final LeagueRepository leagues;
    private final UserAccountRepository users;
    private final MembershipRepository memberships;
    private final LeagueAccess access;
    private final LeagueFactory leagueFactory;
    private final ScoreboardRoster roster;
    private final ScoreTrackerPlayerRepository players;
    private final PokerSessionRepository sessions;
    private final org.springframework.context.ApplicationEventPublisher events;
    private final PokerLive live;

    /** Torneos abiertos a la vez por liga (programados o en juego). */
    static final int MAX_OPEN_SESSIONS = 5;

    @Transactional
    @CacheEvict(value = "userGroups", key = "#email")
    public LeagueView create(String email, CreateLeague request) {
        UserAccount owner = account(email);
        String key = request.creationKey().toString();
        League existing = leagueFactory.repeated(owner, key, request.name(), League.KIND_POKER).orElse(null);
        if (existing != null) return view(existing, owner.getId());
        if (leagues.findByAdminUserId(owner.getId()).stream().filter(League::isPoker).count() >= 20) {
            throw BusinessException.badRequest("Has llegado al máximo de ligas de póker");
        }
        League league = leagueFactory.create(owner, request.name().strip(), League.KIND_POKER, key);
        roster.memberJoined(league, owner);
        return view(league, owner.getId());
    }

    @Transactional(readOnly = true)
    public LeagueView get(String email, Long leagueId) {
        Long userId = account(email).getId();
        return view(visible(leagueId, userId, false), userId);
    }

    @Transactional(readOnly = true)
    public List<Session> history(String email, Long leagueId) {
        visible(leagueId, account(email).getId(), false);
        long now = System.currentTimeMillis();
        return sessions.findByLeagueIdAndClosedAtIsNotNullOrderByScheduledOnDescClosedAtDescIdDesc(leagueId).stream()
                .map(session -> PokerTournament.view(session, now)).toList();
    }

    @Transactional
    public List<Session> editResults(String email, Long leagueId, Long sessionId, EditResults request) {
        Long userId = account(email).getId();
        League league = administered(leagueId, userId);
        PokerSession session = closedSession(league, sessionId);
        checkRevision(session, request.revision());
        PokerTournament.editResults(session, request);
        session.setRevision(session.getRevision() + 1);
        sessions.flush();
        live.changed(league);
        return history(email, leagueId);
    }

    @Transactional
    public List<Session> deleteResult(String email, Long leagueId, Long sessionId) {
        Long userId = account(email).getId();
        League league = administered(leagueId, userId);
        sessions.delete(closedSession(league, sessionId));
        sessions.flush();
        live.changed(league);
        return history(email, leagueId);
    }

    /** Abre o cierra la organización de los torneos a todos los miembros; solo la administración lo decide. */
    @Transactional
    public LeagueView organizing(String email, Long leagueId, Organizing request) {
        Long userId = account(email).getId();
        League league = LeagueAdmins.require(visible(leagueId, userId, true), userId,
                "Solo la administración de la liga puede cambiar quién organiza");
        league.setPokerEveryoneOrganizes(request.everyoneOrganizes());
        live.changed(league);
        return view(league, userId);
    }

    /** El histórico solo lo corrigen quien creó la liga y sus administradores. */
    private League administered(Long leagueId, Long userId) {
        return LeagueAdmins.require(visible(leagueId, userId, true), userId,
                "Solo la administración de la liga puede cambiar el histórico");
    }

    private PokerSession closedSession(League league, Long sessionId) {
        PokerSession session = sessions.findByIdAndLeagueId(sessionId, league.getId())
                .orElseThrow(() -> BusinessException.notFound("Torneo no encontrado"));
        if (session.getClosedAt() == null) throw BusinessException.conflict("El torneo todavía no está cerrado");
        return session;
    }

    @Transactional
    public LeagueView addGuest(String email, Long leagueId, Long sessionId, String name) {
        Long userId = account(email).getId();
        League league = owned(leagueId, userId);
        // Con la mesa empezada también se puede sumar a quien llega tarde.
        PokerSession session = openSession(leagueId, sessionId);
        requireSeat(league, session);
        ScoreTrackerPlayer guest = createGuest(leagueId, name);
        // Si ya estaba en este torneo (se quitó de la liga y se ha reabierto), ha recuperado su sitio.
        if (hasSeat(session, guest.getId())) return changed(league, userId, session);
        List<Entry> entries = new ArrayList<>(session.getEntries());
        entries.add(new Entry(guest.getId(), guest.getName(), 0, 0));
        PokerTournament.seat(session, entries, System.currentTimeMillis());
        return changed(league, userId, session);
    }

    /**
     * Un invitado que se quitó y vuelve con el mismo nombre recupera sus torneos: de él no se guarda nada más que el
     * nombre, y sin esto saldría dos veces en los datos. A quien entra con cuenta se le pregunta (ver {@link #claimPlayer}).
     */
    private ScoreTrackerPlayer createGuest(Long leagueId, String name) {
        List<ScoreTrackerPlayer> existing = players.findByLeagueIdOrderByPositionAsc(leagueId);
        if (existing.size() >= ScoreboardRoster.MAX_POKER_ROSTER) {
            throw BusinessException.badRequest("La liga ha alcanzado el máximo de jugadores");
        }
        String clean = name.strip().replaceAll("\\s+", " ");
        if (clean.isEmpty()) throw BusinessException.badRequest("Escribe el nombre del invitado");
        if (existing.stream().anyMatch(player -> player.getName().equalsIgnoreCase(clean))) {
            throw BusinessException.conflict("Ya hay un jugador con ese nombre");
        }
        ScoreTrackerPlayer guest = players.save(ScoreTrackerPlayer.builder()
                .leagueId(leagueId).name(clean).position(existing.size()).build());
        var roster = existing.stream().map(ScoreTrackerPlayer::getId).collect(java.util.stream.Collectors.toSet());
        for (PokerSession session : sessions.findByLeagueId(leagueId)) {
            session.getEntries().stream()
                    .filter(entry -> !roster.contains(entry.playerId()) && entry.name().equalsIgnoreCase(clean))
                    .findFirst().ifPresent(entry -> handOver(session, entry.playerId(), guest));
        }
        return guest;
    }

    /**
     * Quita a un invitado sin cuenta. Lo hace la administración de la liga y solo si no está apuntado a
     * un torneo abierto; en los cerrados queda su nombre, que va guardado en cada resultado.
     */
    @Transactional
    public LeagueView removeGuest(String email, Long leagueId, Long playerId) {
        Long userId = account(email).getId();
        League league = LeagueAdmins.require(visible(leagueId, userId, true), userId,
                "Solo la administración de la liga puede quitar invitados");
        ScoreTrackerPlayer guest = players.findById(playerId)
                .filter(player -> player.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.notFound("Jugador no encontrado"));
        if (guest.getUserId() != null) {
            throw BusinessException.conflict("Ese jugador tiene cuenta: quítalo desde los miembros de la liga");
        }
        boolean signedUp = sessions.findByLeagueIdAndClosedAtIsNullOrderByScheduledOnAscStartTimeAscIdAsc(leagueId).stream()
                .anyMatch(session -> session.getEntries().stream().anyMatch(entry -> entry.playerId() == playerId));
        if (signedUp) {
            throw BusinessException.conflict("Está apuntado a un torneo abierto: quítalo antes de ese torneo");
        }
        players.delete(guest);
        players.flush();
        live.changed(league);
        return view(league, userId);
    }

    /**
     * Quien acaba de entrar dice qué invitado era: el invitado pasa a ser de su cuenta con todo lo suyo, y el jugador
     * que se le creó al entrar sobra; lo que tuviera pasa al invitado. Elegir el propio es decir que es nuevo. Se dice
     * una sola vez, y nadie es quien ha jugado un torneo con él.
     */
    @Transactional
    public LeagueView claimPlayer(String email, Long leagueId, Long playerId) {
        UserAccount account = account(email);
        Long userId = account.getId();
        League league = visible(leagueId, userId, true);
        ScoreTrackerPlayer target = players.findWithLockById(playerId)
                .filter(player -> player.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.notFound("Jugador no encontrado"));
        if (userId.equals(target.getUserId())) {
            target.setCreatedForAccount(false);
            return view(league, userId);
        }
        if (target.getUserId() != null) throw BusinessException.conflict("Ese jugador ya es de otra persona");
        ScoreTrackerPlayer previous = players.findByLeagueIdAndUserId(leagueId, userId).orElse(null);
        List<PokerSession> all = sessions.findByLeagueId(leagueId);
        List<PokerSession> guests = all.stream().filter(session -> hasSeat(session, playerId)).toList();
        var before = new ScoreTrackerPlayer.GuestBefore(target.getName(), guests.stream().map(PokerSession::getId).toList(),
                guests.stream().filter(session -> previous != null && hasSeat(session, previous.getId()))
                        .map(PokerSession::getId).toList());
        if (previous != null) {
            if (!previous.isCreatedForAccount() || userId.equals(league.getAdminUserId())) {
                throw BusinessException.conflict("Ya tienes tu jugador en esta liga");
            }
            for (PokerSession session : all) {
                handOver(session, previous.getId(), target);
            }
            // Primero se va el suyo: solo puede haber un jugador por cuenta en la liga.
            players.delete(previous);
            players.flush();
        }
        target.setUserId(userId);
        target.setGuestBefore(before);
        target.setCreatedForAccount(false);
        roster.takeAccountName(target, account, players.findByLeagueIdOrderByPositionAsc(leagueId).stream()
                .filter(other -> !other.getId().equals(playerId)).toList());
        players.flush();
        live.changed(league);
        return view(league, userId);
    }

    /**
     * Corrige a quien dijo ser quien no era: el invitado recupera su nombre y los torneos que tenía, y la cuenta se queda
     * los suyos, de antes y de después, en un jugador propio. A quien dijo que era nuevo, solo se le vuelve a preguntar.
     */
    @Transactional
    public LeagueView separatePlayer(String email, Long leagueId, Long playerId) {
        Long userId = account(email).getId();
        League league = LeagueAdmins.require(visible(leagueId, userId, true), userId,
                "Solo la administración de la liga puede separar a un jugador de su cuenta");
        ScoreTrackerPlayer guest = players.findWithLockById(playerId)
                .filter(found -> found.getLeagueId().equals(leagueId))
                .orElseThrow(() -> BusinessException.notFound("Jugador no encontrado"));
        // Repetir el mismo toque no cambia nada.
        if (guest.getUserId() == null || guest.isCreatedForAccount() && !guest.getUserId().equals(league.getAdminUserId())) {
            return view(league, userId);
        }
        if (guest.getUserId().equals(league.getAdminUserId())) {
            throw BusinessException.conflict("Quien creó la liga no se puede separar de su jugador");
        }
        var before = guest.getGuestBefore();
        if (before == null) {
            guest.setCreatedForAccount(true);
        } else {
            split(league, guest, before);
        }
        players.flush();
        live.changed(league);
        return view(league, userId);
    }

    private void split(League league, ScoreTrackerPlayer guest, ScoreTrackerPlayer.GuestBefore before) {
        UserAccount owner = account(guest.getUserId());
        List<PokerSession> played = sessions.findByLeagueId(league.getId()).stream()
                .filter(session -> hasSeat(session, guest.getId())).toList();
        guest.setUserId(null);
        guest.setGuestBefore(null);
        players.flush();
        List<ScoreTrackerPlayer> others = players.findByLeagueIdOrderByPositionAsc(league.getId()).stream()
                .filter(other -> !other.getId().equals(guest.getId())).toList();
        guest.setName(ScoreboardRoster.freeName(before.name(), others));
        java.util.function.Predicate<PokerSession> ofAccount = session -> !before.sessions().contains(session.getId())
                || before.shared().contains(session.getId()) && session.getStartedAt() != null;
        // Quien ya no está en la liga solo conserva un jugador si tiene torneos suyos.
        boolean member = memberships.findByLeagueId(league.getId()).stream()
                .anyMatch(membership -> membership.getUser().getId().equals(owner.getId()));
        ScoreTrackerPlayer own = member || played.stream().anyMatch(ofAccount)
                ? roster.create(league.getId(), owner, players.findByLeagueIdOrderByPositionAsc(league.getId())) : null;
        for (PokerSession session : played) {
            if (ofAccount.test(session)) {
                PokerTournament.swapPlayer(session, guest.getId(), own.getId(), own.getName());
            } else {
                List<Entry> entries = new ArrayList<>(session.getEntries().stream()
                        .map(entry -> entry.playerId() == guest.getId() ? entry.renamed(guest.getName()) : entry).toList());
                if (member && before.shared().contains(session.getId()) && entries.size() < maxEntries(league)) entries.add(new Entry(own.getId(), own.getName(), 0, 0));
                session.setEntries(entries);
            }
            session.setRevision(session.getRevision() + 1);
        }
    }

    /** El sitio de un jugador en un torneo pasa a otro; si los dos estaban confirmados y no ha empezado, queda uno. */
    private static void handOver(PokerSession session, Long fromId, ScoreTrackerPlayer to) {
        if (!hasSeat(session, fromId)) return;
        if (!hasSeat(session, to.getId())) {
            PokerTournament.swapPlayer(session, fromId, to.getId(), to.getName());
        } else if (session.getStartedAt() != null) {
            throw BusinessException.conflict("Los dos habéis jugado el mismo torneo: no sois la misma persona");
        } else {
            session.setEntries(session.getEntries().stream().filter(entry -> entry.playerId() != fromId).toList());
        }
        session.setRevision(session.getRevision() + 1);
    }

    private static boolean hasSeat(PokerSession session, Long playerId) {
        return session.getEntries().stream().anyMatch(entry -> entry.playerId() == playerId);
    }

    /**
     * Se pregunta mientras quede algún invitado que pueda ser: no lo es nadie con quien ya haya compartido mesa. A quien
     * creó la liga no se le pregunta, porque nunca fue un invitado.
     */
    private boolean canSayWho(League league, Long userId, ScoreTrackerPlayer mine, List<ScoreTrackerPlayer> all) {
        if (mine != null && (!mine.isCreatedForAccount() || userId.equals(league.getAdminUserId()))) return false;
        var guests = all.stream().filter(player -> player.getUserId() == null).map(ScoreTrackerPlayer::getId)
                .collect(java.util.stream.Collectors.toSet());
        if (mine != null && !guests.isEmpty()) {
            sessions.findPlayed(league.getId(), "[{\"playerId\": " + mine.getId() + "}]")
                    .forEach(session -> session.getEntries().forEach(entry -> guests.remove(entry.playerId())));
        }
        return !guests.isEmpty();
    }

    @Transactional
    public LeagueView schedule(String email, Long leagueId, CreateSession request) {
        Long userId = account(email).getId();
        League league = owned(leagueId, userId);
        PokerTournament.validate(request.settings());
        String key = request.creationKey() == null ? null : request.creationKey().toString();
        PokerSession repeated = key == null ? null : sessions.findByLeagueIdAndCreationKey(leagueId, key).orElse(null);
        if (repeated != null) {
            // Se perdió la respuesta: vale lo último que se mandó, si nadie lo ha tocado todavía.
            if (repeated.getRevision() == 0) {
                fill(repeated, request);
                live.changed(league);
            }
            return view(league, userId).opened(repeated.getId());
        }
        if (sessions.countByLeagueIdAndClosedAtIsNull(leagueId) >= MAX_OPEN_SESSIONS) {
            throw BusinessException.conflict("Ya hay " + MAX_OPEN_SESSIONS + " torneos programados en la liga");
        }
        var session = new PokerSession();
        session.setLeagueId(leagueId);
        session.setCreationKey(key);
        fill(session, request);
        sessions.save(session);
        var recipients = memberships.findByLeagueId(leagueId).stream()
                .map(member -> member.getUser().getId()).filter(id -> !id.equals(userId))
                .collect(java.util.stream.Collectors.toSet());
        events.publishEvent(new PokerNotificationEvent(recipients,
                new app.porrapp.service.notification.PushMessage("Nuevo torneo de póker",
                        league.getName() + " · " + request.date().format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy"))
                                + (request.time() == null ? "" : " a las " + request.time().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm")))
                                + (session.getPlaceName() == null ? "" : " · " + session.getPlaceName())
                                + ". Apúntate y confirma tu asistencia.",
                        "/?group=" + leagueId + "&torneo=" + session.getId(), "poker-scheduled-" + session.getId()),
                System.currentTimeMillis() + 24 * 60 * 60 * 1000L));
        live.changed(league);
        return view(league, userId).opened(session.getId());
    }

    private static void fill(PokerSession session, CreateSession request) {
        session.setScheduledOn(request.date());
        session.setStartTime(request.time());
        session.setSettings(request.settings());
        PokerTournament.place(session, request.place());
    }

    @Transactional
    public LeagueView edit(String email, Long leagueId, Long sessionId, EditSession request) {
        Long userId = account(email).getId();
        League league = owned(leagueId, userId);
        PokerSession session = openSession(leagueId, sessionId);
        checkRevision(session, request.revision());
        PokerTournament.place(session, request.place());
        if (session.getStartedAt() != null) {
            // Con la mesa en juego se corrigen los ajustes sobre la marcha; la fecha ya no cambia.
            PokerTournament.editLive(session, request.settings(), System.currentTimeMillis());
            return changed(league, userId, session);
        }
        PokerTournament.validate(request.settings());
        session.setScheduledOn(request.date());
        session.setStartTime(request.time());
        session.setSettings(request.settings());
        return changed(league, userId, session);
    }

    @Transactional
    public LeagueView attendance(String email, Long leagueId, Long sessionId, Attendance request) {
        Long userId = account(email).getId();
        League league = visible(leagueId, userId, true);
        PokerSession session = openSession(leagueId, sessionId);
        // Quien llega tarde puede entrar con la mesa empezada. Salir, solo antes de empezar; después, solo
        // lo saca quien organiza (por si se apuntó por error).
        if (!request.attending() && request.playerId() == null) registration(session);
        ScoreTrackerPlayer player;
        if (request.playerId() == null) {
            player = players.findByLeagueIdAndUserId(leagueId, userId)
                    .orElseThrow(() -> BusinessException.notFound("No se encontró tu jugador"));
        } else {
            requireOwner(league, userId);
            player = players.findById(request.playerId())
                    .filter(candidate -> candidate.getLeagueId().equals(leagueId))
                    .orElseThrow(() -> BusinessException.notFound("Jugador no encontrado"));
        }
        List<Entry> entries = new ArrayList<>(session.getEntries());
        boolean attending = entries.stream().anyMatch(entry -> entry.playerId() == player.getId());
        if (request.attending() == attending) return view(league, userId);
        if (request.attending()) {
            requireSeat(league, session);
            // Con uno solo en pie ya hay ganador: quien se apunta solo no vuelve a abrir la partida.
            if (request.playerId() == null && !session.getEliminations().isEmpty()
                    && session.getEntries().size() - session.getEliminations().size() <= 1) {
                throw BusinessException.conflict("El torneo ya tiene ganador: solo falta cerrarlo");
            }
            entries.add(new Entry(player.getId(), player.getName(), 0, 0));
        } else if (session.getStartedAt() != null) {
            PokerTournament.removeEntry(session, player.getId());
            return changed(league, userId, session);
        } else {
            entries.removeIf(entry -> entry.playerId() == player.getId());
        }
        PokerTournament.seat(session, entries, System.currentTimeMillis());
        return changed(league, userId, session);
    }

    private static final java.util.Set<Action> PLAYER_MARKS = java.util.EnumSet.of(Action.REBUY, Action.ADD_ON,
            Action.UNDO_REBUY, Action.UNDO_ADD_ON, Action.ELIMINATE, Action.UNDO_ELIMINATION);
    /** Correcciones que no respetan cortes ni límites: solo el organizador del torneo y la administración. */
    private static final java.util.Set<Action> EDIT_ACTIONS = java.util.EnumSet.of(Action.SET_EXTRAS,
            Action.SWAP_PLAYER, Action.SET_CLOCK, Action.SET_ELIMINATIONS);

    @Transactional
    public LeagueView command(String email, Long leagueId, Long sessionId, Command command) {
        Long userId = account(email).getId();
        // Recompras, add-ons y eliminaciones los apunta cualquier miembro; el resto, solo quien organiza.
        League league = PLAYER_MARKS.contains(command.action())
                ? visible(leagueId, userId, true)
                : EDIT_ACTIONS.contains(command.action()) ? editor(leagueId, userId) : owned(leagueId, userId);
        PokerSession session = openSession(leagueId, sessionId);
        if (PLAYER_MARKS.contains(command.action()) && command.playerId() != null && command.seen() != null) {
            checkSeen(session, command);
        } else {
            checkRevision(session, command.revision());
        }
        if (command.action() == Action.SWAP_PLAYER) {
            String replaced = name(session, command.playerId());
            record(session, userId, "cambió a " + replaced + " por " + swap(session, leagueId, command));
            return changed(league, userId, session);
        }
        if (command.action() == Action.CANCEL) {
            registration(session);
            sessions.delete(session);
            live.changed(league);
            return view(league, userId);
        }
        BlindClock previous = session.getBlindClock();
        PokerTournament.apply(session, command, System.currentTimeMillis());
        if (EDIT_ACTIONS.contains(command.action())
                || PLAYER_MARKS.contains(command.action()) && !organizes(league, userId) && !seated(session, userId)) record(session, userId, describe(session, command));
        session.setBlindClock(PokerTournament.clockAt(session.getBlindClock(), session.getSettings().levels(),
                System.currentTimeMillis()));
        notifyClock(league, session, previous);
        return changed(league, userId, session);
    }

    /** Si ha jugado esta mesa, aunque ya haya caído. */
    private boolean seated(PokerSession session, Long userId) {
        return players.findByLeagueIdAndUserId(session.getLeagueId(), userId)
                .filter(player -> session.getEntries().stream().anyMatch(entry -> entry.playerId() == player.getId()))
                .isPresent();
    }

    /** Cambia al jugador y devuelve el nombre de quien entra. */
    private String swap(PokerSession session, Long leagueId, Command command) {
        if (session.getStartedAt() == null) throw BusinessException.conflict("El torneo todavía no ha empezado");
        if (command.playerId() == null || (command.newPlayerId() == null) == (command.guestName() == null)) {
            throw BusinessException.badRequest("Indica el jugador y por quién se cambia, o el nombre de un invitado");
        }
        if (command.newPlayerId() != null && session.getEntries().stream()
                .anyMatch(entry -> entry.playerId() == command.newPlayerId())) {
            throw BusinessException.conflict("Ese jugador ya está en la mesa");
        }
        ScoreTrackerPlayer replacement = command.newPlayerId() != null
                ? players.findById(command.newPlayerId())
                        .filter(candidate -> candidate.getLeagueId().equals(leagueId))
                        .orElseThrow(() -> BusinessException.notFound("Jugador no encontrado"))
                : createGuest(leagueId, command.guestName());
        // El invitado nuevo ha recuperado su sitio en este torneo: o era él mismo, o ya estaba en la mesa.
        if (hasSeat(session, replacement.getId())) {
            if (hasSeat(session, command.playerId())) throw BusinessException.conflict("Ese jugador ya está en la mesa");
            return replacement.getName();
        }
        PokerTournament.swapPlayer(session, command.playerId(), replacement.getId(), replacement.getName());
        return replacement.getName();
    }

    private static String name(PokerSession session, Long playerId) {
        return session.getEntries().stream().filter(entry -> playerId != null && entry.playerId() == playerId)
                .map(Entry::name).findFirst().orElse("un jugador");
    }

    private static String count(int value, String one, String many) {
        return value + " " + (value == 1 ? one : many);
    }

    /** Frase del registro de cambios, sin el nombre de quien lo hizo: «puso a Marta con 3 recompras…». */
    private static String describe(PokerSession session, Command command) {
        return switch (command.action()) {
            case SET_EXTRAS -> "dejó a " + name(session, command.playerId()) + " con "
                    + count(command.rebuys(), "recompra", "recompras") + " y "
                    + count(command.addOns(), "add-on", "add-ons");
            case SET_CLOCK -> {
                var levels = session.getSettings().levels();
                int index = command.level();
                long seconds = Math.max(1, session.getBlindClock().remainingMs() / 1000);
                long played = levels.stream().limit(index + 1L).filter(level -> level.big() != 0).count();
                String where = levels.get(index).big() == 0 ? "el descanso tras el nivel " + played : "el nivel " + played;
                yield String.format("puso el reloj en %s con %02d:%02d", where, seconds / 60, seconds % 60);
            }
            case SET_ELIMINATIONS -> session.getEliminations().isEmpty()
                    ? "dejó a todos en juego"
                    : "dejó caídos, por orden: " + session.getEliminations().stream()
                            .map(id -> name(session, id)).collect(java.util.stream.Collectors.joining(", "));
            case REBUY -> "apuntó una recompra a " + name(session, command.playerId());
            case ADD_ON -> "apuntó un add-on a " + name(session, command.playerId());
            case UNDO_REBUY -> "quitó una recompra a " + name(session, command.playerId());
            case UNDO_ADD_ON -> "quitó un add-on a " + name(session, command.playerId());
            case ELIMINATE -> "eliminó a " + name(session, command.playerId());
            case UNDO_ELIMINATION -> "quitó la eliminación de " + name(session, command.playerId());
            default -> "corrigió el torneo";
        };
    }

    private static final int MAX_EDITS = 100;

    /** Apunta una corrección a mano en el registro del torneo, que ve toda la liga. */
    private void record(PokerSession session, Long userId, String text) {
        var edits = new ArrayList<>(session.getEdits());
        edits.add(new Edit(System.currentTimeMillis(), account(userId).getParticipantName(), text));
        session.setEdits(List.copyOf(edits.subList(Math.max(0, edits.size() - MAX_EDITS), edits.size())));
    }

    private UserAccount account(Long userId) {
        return users.findById(userId).orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));
    }

    /** Reabre el último torneo cerrado de la liga durante las 24 horas siguientes al cierre. */
    @Transactional
    public LeagueView reopen(String email, Long leagueId, Long sessionId, long revision) {
        Long userId = account(email).getId();
        League league = editor(leagueId, userId);
        PokerSession session = closedSession(league, sessionId);
        checkRevision(session, revision);
        boolean latest = sessions.findByLeagueIdAndClosedAtIsNotNullOrderByScheduledOnDescClosedAtDescIdDesc(leagueId).stream()
                .allMatch(other -> other.getClosedAt() <= session.getClosedAt());
        if (!latest) throw BusinessException.conflict("Solo se puede reabrir el último torneo cerrado");
        if (System.currentTimeMillis() - session.getClosedAt() > REOPEN_WINDOW_MS) {
            throw BusinessException.conflict("Solo se puede reabrir durante las 24 horas siguientes al cierre");
        }
        PokerTournament.reopen(session);
        record(session, userId, "reabrió el torneo");
        return changed(league, userId, session);
    }

    private static final long REOPEN_WINDOW_MS = 24 * 60 * 60 * 1000L;

    @Transactional
    public void advanceClock(Long leagueId) {
        League league = leagues.findWithLockById(leagueId).orElse(null);
        if (league == null) return;
        boolean advanced = false;
        for (PokerSession session : sessions.findByLeagueIdAndClosedAtIsNullOrderByScheduledOnAscStartTimeAscIdAsc(leagueId)) {
            BlindClock previous = session.getBlindClock();
            // Con el torneo ya ganado no hay más niveles que anunciar.
            if (previous == null || PokerTournament.won(session)) continue;
            BlindClock current = PokerTournament.clockAt(previous, session.getSettings().levels(),
                    System.currentTimeMillis());
            if (current.level() == previous.level()
                    && (current.remainingMs() == 0) == (previous.remainingMs() == 0)) continue;
            session.setBlindClock(current);
            notifyClock(league, session, previous);
            advanced = true;
        }
        // El reloj lo calcula cada pantalla; el aviso solo confirma el cambio de nivel a quien lo esté viendo.
        if (advanced) live.changed(league);
    }

    private void notifyClock(League league, PokerSession session, BlindClock previous) {
        BlindClock current = session.getBlindClock();
        if (current == null || session.getClosedAt() != null) return;
        if (previous != null && previous.level() == current.level()
                && (previous.remainingMs() == 0) == (current.remainingMs() == 0)) return;
        BlindLevel level = session.getSettings().levels().get(current.level());
        String title;
        String body;
        if (previous == null) {
            title = "Ha empezado el torneo";
            body = "Entra en la mesa. Ciegas " + level.small() + " / " + level.big()
                    + (level.ante() > 0 ? " · Ante " + level.ante() : "") + ".";
        } else if (current.remainingMs() == 0) {
            title = "Ha terminado el último nivel";
            body = "Se mantienen las ciegas " + level.small() + " / " + level.big() + " y el ante " + level.ante() + ".";
        } else if (level.big() == 0) {
            title = "Descanso de póker";
            body = "Empieza un descanso de " + level.minutes() + " minutos.";
        } else {
            // Los descansos no cuentan: tras el nivel 2 y el descanso, avisa del nivel 3.
            long number = session.getSettings().levels().stream().limit(current.level() + 1L)
                    .filter(blinds -> blinds.big() != 0).count();
            title = "Nivel " + number + " de póker";
            body = "Ciegas " + level.small() + " / " + level.big() + " · Ante " + level.ante()
                    + " · " + level.minutes() + " minutos.";
        }
        var entered = session.getEntries().stream().map(Entry::playerId).collect(java.util.stream.Collectors.toSet());
        var memberIds = memberships.findByLeagueId(league.getId()).stream().map(m -> m.getUser().getId())
                .collect(java.util.stream.Collectors.toSet());
        var recipients = players.findByLeagueIdOrderByPositionAsc(league.getId()).stream()
                .filter(player -> entered.contains(player.getId()) && memberIds.contains(player.getUserId()))
                .map(ScoreTrackerPlayer::getUserId).collect(java.util.stream.Collectors.toSet());
        events.publishEvent(new PokerNotificationEvent(recipients,
                new app.porrapp.service.notification.PushMessage(title, league.getName() + ". " + body,
                        "/poker/mesa?group=" + league.getId() + "&torneo=" + session.getId(), "poker-clock-" + session.getId()),
                current.endsAt() == null ? System.currentTimeMillis() + 300_000 : current.endsAt()));
    }

    private LeagueView changed(League league, Long userId, PokerSession session) {
        session.setRevision(session.getRevision() + 1);
        live.changed(league);
        return view(league, userId);
    }

    private UserAccount account(String email) {
        return users.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));
    }

    private League visible(Long leagueId, Long userId, boolean lock) {
        return access.member(userId, leagueId, League.KIND_POKER, lock, "Liga de póker no encontrada");
    }

    private League owned(Long leagueId, Long userId) {
        League league = visible(leagueId, userId, true);
        requireOwner(league, userId);
        return league;
    }

    /** Quien puede corregir la mesa a mano: la administración y quienes organizan por rol, no «todos organizan». */
    private League editor(Long leagueId, Long userId) {
        League league = visible(leagueId, userId, true);
        if (!league.canOrganize(userId)) {
            throw BusinessException.forbidden("Solo el organizador o la administración pueden editar el torneo");
        }
        return league;
    }

    /** Quien organiza los torneos; llamar solo con la pertenencia a la liga ya comprobada. */
    private static boolean organizes(League league, Long userId) {
        return league.isPokerEveryoneOrganizes() || league.canOrganize(userId);
    }

    private static void requireOwner(League league, Long userId) {
        if (!organizes(league, userId)) {
            throw BusinessException.forbidden("Solo el organizador puede hacer ese cambio");
        }
    }

    /** Torneo abierto de esa liga para la vista previa pública de su enlace; vacío si está cerrado o es de otra. */
    @Transactional(readOnly = true)
    public java.util.Optional<PokerSession> openTournament(Long leagueId, Long sessionId) {
        return sessions.findByIdAndLeagueId(sessionId, leagueId).filter(session -> session.getClosedAt() == null);
    }

    private PokerSession openSession(Long leagueId, Long sessionId) {
        PokerSession session = sessions.findByIdAndLeagueId(sessionId, leagueId)
                .orElseThrow(() -> BusinessException.notFound("Torneo no encontrado"));
        if (session.getClosedAt() != null) throw BusinessException.conflict("El torneo ya está cerrado");
        return session;
    }

    private static void registration(PokerSession session) {
        if (session.getStartedAt() != null) throw BusinessException.conflict("El torneo ya ha empezado");
    }

    private static int maxEntries(League league) {
        return Math.min(league.getPlan().maxPokerEntries(), PokerTournament.MAX_ENTRIES);
    }

    private static void requireSeat(League league, PokerSession session) {
        LeaguePlan plan = league.getPlan();
        int max = maxEntries(league);
        if (session.getEntries().size() >= max) {
            throw BusinessException.conflict("El plan " + plan.label() + " admite hasta " + max
                    + " jugadores por torneo");
        }
    }

    private static void checkRevision(PokerSession session, long revision) {
        if (session.getRevision() != revision) {
            throw BusinessException.conflict("El torneo ha cambiado. Revisa los datos antes de intentarlo de nuevo");
        }
    }

    /**
     * Dos personas marcan a la vez: con la liga bloqueada, la segunda marca vale si su jugador sigue como lo veía
     * quien la hizo. La misma marca repetida (doble toque o dos móviles) ya no coincide y se rechaza.
     */
    private static void checkSeen(PokerSession session, Command command) {
        Seen seen = command.seen();
        boolean same = session.getEntries().stream().anyMatch(entry -> entry.playerId() == command.playerId()
                && entry.rebuys() == seen.rebuys() && entry.addOns() == seen.addOns()
                && session.getEliminations().contains(entry.playerId()) == seen.out());
        if (!same) {
            throw BusinessException.conflict("Alguien acaba de cambiar a " + name(session, command.playerId())
                    + ". Revisa sus datos antes de intentarlo de nuevo");
        }
    }

    private LeagueView view(League league, Long userId) {
        long now = System.currentTimeMillis();
        Long id = league.getId();
        var rosterEntries = players.findByLeagueIdOrderByPositionAsc(id);
        ScoreTrackerPlayer mine = rosterEntries.stream().filter(player -> userId.equals(player.getUserId()))
                .findFirst().orElse(null);
        Long myPlayerId = mine == null ? null : mine.getId();
        // Primero los que están en juego; después los programados, del más próximo al más lejano.
        List<Session> upcoming = sessions.findByLeagueIdAndClosedAtIsNullOrderByScheduledOnAscStartTimeAscIdAsc(id).stream()
                .sorted(java.util.Comparator.comparing(session -> session.getStartedAt() == null))
                .map(session -> PokerTournament.view(session, now)).toList();
        Session current = upcoming.isEmpty() ? null : upcoming.get(0);
        var members = new java.util.HashSet<>(memberships.findUserIdsByLeagueId(id));
        Map<Long, String> avatars = new HashMap<>();
        users.findAllById(rosterEntries.stream().map(ScoreTrackerPlayer::getUserId).filter(Objects::nonNull).toList())
                .forEach(user -> avatars.put(user.getId(), user.getAvatarUrl()));
        return new LeagueView(id, league.getName(), league.getJoinCode(), organizes(league, userId),
                league.isAdmin(userId), league.canOrganize(userId), league.isPokerEveryoneOrganizes(),
                league.getPlan().name(), league.getPlan().maxPokerEntries(), league.isPokerMusic(),
                myPlayerId, rosterEntries.stream()
                .map(player -> new Player(player.getId(), player.getName(), player.getUserId() == null,
                        player.getUserId(), avatars.get(player.getUserId()),
                        player.getUserId() != null && !player.isCreatedForAccount()
                                && !player.getUserId().equals(league.getAdminUserId()),
                        player.getUserId() != null && !members.contains(player.getUserId()))).toList(),
                current, upcoming, now, canSayWho(league, userId, mine, rosterEntries), null);
    }
}
