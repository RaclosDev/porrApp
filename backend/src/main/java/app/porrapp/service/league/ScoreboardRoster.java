package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.model.UserAccount;
import app.porrapp.dto.PokerDTO.Entry;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.PokerSessionRepository;
import app.porrapp.repository.ScoreTrackerPlayerRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Quién es quién en una liga de marcador: al entrar un miembro aparece como jugador nuevo. Nunca se
 * atribuye un historial por coincidencia de nombre; el usuario puede reclamarlo expresamente.
 */
@Service
@RequiredArgsConstructor
public class ScoreboardRoster {

    static final int MAX_POKER_ROSTER = 100;
    /** Jugadores de una liga de juegos; con la liga completa no entra nadie más. */
    static final int MAX_BOARD_ROSTER = 40;
    static final int MAX_NAME_LENGTH = 40;

    private final ScoreTrackerPlayerRepository players;
    private final PokerSessionRepository sessions;
    private final LeagueRepository leagues;
    private final PokerLive live;

    /**
     * Apunta al usuario como jugador de la liga si aún no lo está. Repetirlo no duplica nada. Con la liga
     * completa falla, y con ello se deshace el alta: nadie queda como miembro sin jugador.
     */
    @Transactional
    public void memberJoined(League league, UserAccount account) {
        Long leagueId = league.getId();
        Long userId = account.getId();
        if (players.findByLeagueIdAndUserId(leagueId, userId).isPresent()) return;
        List<ScoreTrackerPlayer> all = players.findByLeagueIdOrderByPositionAsc(leagueId);
        if (league.isPoker() && all.size() >= MAX_POKER_ROSTER) {
            throw BusinessException.conflict("La liga ha alcanzado el máximo de jugadores");
        }
        if (!league.isPoker() && all.size() >= MAX_BOARD_ROSTER) {
            throw BusinessException.conflict("La liga está completa: admite " + MAX_BOARD_ROSTER + " jugadores");
        }
        create(leagueId, account, all);
    }

    /** El jugador de una cuenta que aún no ha dicho quién es, sin mirar si la liga está completa. */
    ScoreTrackerPlayer create(Long leagueId, UserAccount account, List<ScoreTrackerPlayer> all) {
        return players.save(ScoreTrackerPlayer.builder().leagueId(leagueId).name(freeName(displayName(account), all))
                .userId(account.getId()).position(all.size()).createdForAccount(true).build());
    }

    /**
     * Cuando el usuario cambia de apodo, sus jugadores siguen el cambio: el de la liga y su inscripción
     * en el torneo abierto. Si el organizador ya le puso otro nombre al jugador, no se toca.
     */
    @Transactional
    public void memberRenamed(UserAccount account, String oldName) {
        for (ScoreTrackerPlayer player : players.findByUserIdOrderByLeagueIdAsc(account.getId())) {
            if (!player.getName().equals(oldName)) continue;
            Long leagueId = player.getLeagueId();
            // El mismo bloqueo que las órdenes de póker: si no, una orden a la vez perdería o pisaría la inscripción.
            leagues.findWithLockById(leagueId);
            List<ScoreTrackerPlayer> others = players.findByLeagueIdOrderByPositionAsc(leagueId).stream()
                    .filter(other -> !other.getId().equals(player.getId())).toList();
            takeAccountName(player, account, others);
        }
    }

    /** El jugador pasa a llamarse como su cuenta, también en los torneos abiertos; en los cerrados queda el de entonces. */
    void takeAccountName(ScoreTrackerPlayer player, UserAccount account, List<ScoreTrackerPlayer> others) {
        String newName = freeName(displayName(account), others);
        player.setName(newName);
        sessions.findByLeagueIdAndClosedAtIsNullOrderByScheduledOnAscStartTimeAscIdAsc(player.getLeagueId()).forEach(session ->
                session.setEntries(session.getEntries().stream()
                        .map(entry -> entry.playerId() == player.getId() ? entry.renamed(newName) : entry)
                        .toList()));
    }

    /**
     * La pertenencia controla el acceso; el vínculo histórico se conserva si el usuario vuelve. Solo deja su plaza en
     * los torneos de póker sin empezar: en los que están en juego o cerrados ya ha pagado su entrada.
     */
    @Transactional
    public void memberLeft(League league, Long userId) {
        if (!league.isPoker()) return;
        Long leagueId = league.getId();
        // El mismo bloqueo que las órdenes de póker, antes de leer los torneos.
        leagues.findWithLockById(leagueId);
        players.findByLeagueIdAndUserId(leagueId, userId).ifPresent(player -> {
            for (var session : sessions.findByLeagueIdAndClosedAtIsNullOrderByScheduledOnAscStartTimeAscIdAsc(leagueId)) {
                List<Entry> staying = session.getEntries().stream()
                        .filter(entry -> entry.playerId() != player.getId()).toList();
                if (session.getStartedAt() != null || staying.size() == session.getEntries().size()) continue;
                session.setEntries(staying);
                session.setRevision(session.getRevision() + 1);
            }
        });
        live.changed(league);
    }

    /** Cómo se llama el usuario en la liga: su nombre de jugador de la app, o el de su cuenta. */
    static String displayName(UserAccount account) {
        String name = clean(account.getParticipantName());
        if (name.isEmpty()) name = clean(account.getGoogleName());
        if (name.isEmpty()) name = "Jugador";
        return name.length() > MAX_NAME_LENGTH ? name.substring(0, MAX_NAME_LENGTH) : name;
    }

    /** El nombre tal cual si está libre; si no, con un número para que no se repitan. */
    static String freeName(String wanted, List<ScoreTrackerPlayer> existing) {
        java.util.Set<String> taken = existing.stream()
                .map(player -> player.getName().toLowerCase(java.util.Locale.ROOT))
                .collect(java.util.stream.Collectors.toSet());
        if (!taken.contains(wanted.toLowerCase(java.util.Locale.ROOT))) return wanted;
        for (int number = 2; ; number++) {
            String suffix = " (" + number + ")";
            String base = wanted.length() + suffix.length() > MAX_NAME_LENGTH
                    ? wanted.substring(0, MAX_NAME_LENGTH - suffix.length()) : wanted;
            String candidate = base + suffix;
            if (!taken.contains(candidate.toLowerCase(java.util.Locale.ROOT))) return candidate;
        }
    }

    private static String clean(String value) {
        return value == null ? "" : value.trim().replaceAll("\\s+", " ");
    }
}
