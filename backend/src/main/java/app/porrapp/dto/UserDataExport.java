package app.porrapp.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * Copia de los datos personales del usuario (derecho de acceso y portabilidad, arts. 15 y 20 RGPD).
 * Solo incluye datos propios: de otros miembros de sus ligas no se exporta nada.
 */
public record UserDataExport(
        Instant exportedAt,
        Profile profile,
        List<LeagueMembership> leagues,
        List<PredictionExport> predictions,
        List<PushDevice> pushDevices,
        List<SentNotification> pushNotifications,
        List<PasskeyExport> passkeys,
        List<BoardGamePlayer> boardGames,
        List<PokerSong> pokerSongs,
        List<PokerTournamentEntry> pokerTournaments,
        List<LeftLeague> leftLeagues,
        List<SurvivorLeftRound> survivorLeftRounds,
        List<CashMove> cashMoves,
        List<Ban> bans) {

    /** Liga de la que se ha expulsado a la cuenta y a la que no puede volver. */
    public record Ban(Long leagueId, Instant at) {
    }

    /** Dinero apuntado en su saldo en una liga que se paga por jornadas; en negativo, lo que se le ha pagado. */
    public record CashMove(Long leagueId, int cents, Instant at) {
    }

    /** Jornada empezada de una liga superviviente de la que la cuenta salió, con lo elegido: si vuelve, sigue contando. */
    public record SurvivorLeftRound(Long leagueId, String round, Long matchId, String sign) {
    }

    /**
     * Lo que se conserva de una liga con premios de la que la cuenta se fue: {@code points} son sus puntos en cada
     * jornada ya acabada (en JSON), que siguen contando en los pagos de entonces.
     */
    public record LeftLeague(Long leagueId, String name, Instant joinedAt, Instant leftAt, String points) {
    }

    /**
     * Torneo de póker al que la cuenta está apuntada o que ha jugado. {@code status} dice si aún no ha
     * empezado (SCHEDULED: solo consta que va), se está jugando (PLAYING) o está cerrado (CLOSED); el
     * puesto, lo pagado, el premio y los puntos solo existen en los cerrados.
     */
    public record PokerTournamentEntry(Long leagueId, Long tournamentId, LocalDate date, String status,
                                       String playerName, int rebuys, int addOns, Long finalChips,
                                       Integer place, Long paidCents, Long prizeCents, BigDecimal points) {
    }

    /** Una partida de juegos de mesa que ha jugado la cuenta: su resultado, sin los de los demás. */
    public record BoardGameMatch(Long matchId, String game, LocalDate playedOn, String status, Instant startedAt,
                                 Instant finishedAt, Long finalTotal, Integer placement, Integer leaguePoints) {
    }

    /** Canción que la cuenta tiene pedida en la cola de música de una liga de póker. */
    public record PokerSong(Long leagueId, String title, String channel, String videoId, Instant requestedAt) {
    }

    /**
     * El jugador que la cuenta tiene en cada liga de juegos de mesa, con las partidas jugadas, los puntos de liga
     * y lo que ha respondido a las quedadas programadas.
     */
    public record BoardGamePlayer(Long leagueId, String name, int matchesPlayed, int leaguePoints,
                                  List<BoardGameMatch> matches, List<BoardNightAnswer> nightAnswers) {
    }

    /**
     * Lo que la cuenta ha respondido a una quedada de juegos de mesa: YES (viene), NO (no viene) o MAYBE (quizá).
     * De la quedada solo consta el día: ni su título, ni quién más ha respondido.
     */
    public record BoardNightAnswer(Long nightId, LocalDate date, String answer) {
    }

    /** De cada llave de acceso, su nombre y fechas; la clave pública no es un dato personal útil. */
    public record PasskeyExport(String name, Instant createdAt, Instant lastUsedAt) {
    }

    public record Profile(String email, String participantName, Instant registeredAt,
                          java.time.Instant lastActiveAt, boolean hasAvatar, boolean matchRemindersEnabled, boolean memberJoinedAlertsEnabled,
                          boolean matchdayFinishedAlertsEnabled, boolean pokerAlertsEnabled,
                          boolean boardGameAlertsEnabled, Integer androidAppVersion, Instant androidAppSeenAt,
                          Instant iphoneSeenAt, Instant androidSeenAt, String timeZone) {
    }

    /** {@code kind} es la clase de liga: POOL (porra), SCOREBOARD (juegos de mesa), POKER o TOURNAMENT. */
    public record LeagueMembership(Long leagueId, String leagueName, String kind, String role, String paymentStatus,
                                   Instant joinedAt) {
    }

    public record PredictionExport(Long id, Long leagueId, String leagueName, String name, String paymentStatus,
                                   BigDecimal paymentAmount, Integer totalPoints, Instant createdAt,
                                   PredictionDataDTO bracket, String topScorer, List<MatchPick> matchPicks) {
    }

    public record MatchPick(Long matchId, Integer homeScore, Integer awayScore, String sign, Integer points,
                            Instant updatedAt) {
    }

    /** Del dispositivo solo se indica cuándo se activaron los avisos; las claves de cifrado no se exportan. */
    public record PushDevice(Instant subscribedAt) {
    }

    /** Avisos push recibidos en los últimos 30 días. */
    public record SentNotification(String title, String body, Instant sentAt) {
    }
}
