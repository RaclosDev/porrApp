package app.porrapp.service.account;

import app.porrapp.dto.UserDataExport;
import app.porrapp.dto.PokerDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.Prediction;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.model.BoardGame;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.model.BoardNight;
import app.porrapp.model.BoardNightPlayer;
import app.porrapp.model.PokerSession;
import app.porrapp.model.BoardSidePlayer;
import app.porrapp.model.ScorerPick;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.LeagueBanRepository;
import app.porrapp.repository.LeagueCashMoveRepository;
import app.porrapp.repository.LeaguePrizeLeaverRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PasskeyRepository;
import app.porrapp.repository.PokerMusicRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.PushNotificationLogRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.ScoreTrackerPlayerRepository;
import app.porrapp.repository.BoardGameRepository;
import app.porrapp.repository.BoardMatchRepository;
import app.porrapp.repository.BoardMatchSideRepository;
import app.porrapp.repository.BoardNightPlayerRepository;
import app.porrapp.repository.BoardNightRepository;
import app.porrapp.repository.PokerSessionRepository;
import app.porrapp.repository.BoardSidePlayerRepository;
import app.porrapp.repository.ScorerPickRepository;
import app.porrapp.repository.SurvivorLeftPickRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.service.league.PokerResults;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** Reúne los datos personales del usuario para descargarlos (arts. 15 y 20 RGPD). */
@Service
@RequiredArgsConstructor
public class UserDataExportService {

    private final UserAccountRepository userAccountRepository;
    private final MembershipRepository membershipRepository;
    private final PredictionRepository predictionRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final PushSubscriptionRepository pushSubscriptionRepository;
    private final PushNotificationLogRepository pushNotificationLogRepository;
    private final PasskeyRepository passkeyRepository;
    private final ScoreTrackerPlayerRepository scoreTrackerPlayerRepository;
    private final BoardSidePlayerRepository boardSidePlayerRepository;
    private final BoardMatchSideRepository boardMatchSideRepository;
    private final ScorerPickRepository scorerPickRepository;
    private final PokerMusicRepository pokerMusicRepository;
    private final PokerSessionRepository pokerSessionRepository;
    private final BoardMatchRepository boardMatchRepository;
    private final BoardGameRepository boardGameRepository;
    private final BoardNightRepository boardNightRepository;
    private final BoardNightPlayerRepository boardNightPlayerRepository;
    private final LeaguePrizeLeaverRepository leaguePrizeLeaverRepository;
    private final LeagueCashMoveRepository leagueCashMoveRepository;
    private final LeagueBanRepository leagueBanRepository;
    private final SurvivorLeftPickRepository leftPickRepository;

    @Transactional(readOnly = true)
    public UserDataExport export(String email) {
        UserAccount user = userAccountRepository.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));

        var profile = new UserDataExport.Profile(user.getGoogleEmail(), user.getParticipantName(), user.getLinkedAt(),
                user.getLastActiveAt(), user.getAvatarKey() != null, user.isMatchRemindersEnabled(), user.isMemberJoinedAlertsEnabled(),
                user.isMatchdayFinishedAlertsEnabled(), user.isPokerAlertsEnabled(), user.isBoardGameAlertsEnabled(),
                user.getAndroidAppVersion(), user.getAndroidAppSeenAt(),
                user.getIphoneSeenAt(), user.getAndroidSeenAt(), user.getZone().getId());

        var leagues = membershipRepository.findByUserId(user.getId()).stream()
                .map(m -> new UserDataExport.LeagueMembership(m.getLeague().getId(), m.getLeague().getName(),
                        m.getLeague().getKind(), m.getRole(), m.getPaymentStatus(), m.getJoinedAt()))
                .sorted(Comparator.comparing(UserDataExport.LeagueMembership::leagueId))
                .toList();

        List<Prediction> predictions = predictionRepository.findByUserGoogleEmailWithUserAndEdition(email);
        Map<Long, List<MatchPrediction>> picksByPrediction = predictions.isEmpty() ? Map.of()
                : matchPredictionRepository.findWithMatchByPredictionIdIn(
                                predictions.stream().map(Prediction::getId).toList()).stream()
                        .collect(Collectors.groupingBy(mp -> mp.getPrediction().getId()));
        Map<Long, String> scorerByPrediction = scorerPickRepository.findAllById(
                        predictions.stream().map(Prediction::getId).toList()).stream()
                .collect(Collectors.toMap(ScorerPick::getPredictionId, ScorerPick::getWrittenName));

        var predictionExports = predictions.stream()
                .sorted(Comparator.comparing(Prediction::getId))
                .map(p -> new UserDataExport.PredictionExport(p.getId(), p.getEdition().getLeague().getId(),
                        p.getEdition().getLeague().getName(), p.getName(), p.getPaymentStatus(), p.getPaymentAmount(),
                        p.getTotalPoints(), p.getCreatedAt(), p.getBracketData(), scorerByPrediction.get(p.getId()),
                        picksByPrediction.getOrDefault(p.getId(), List.of()).stream()
                                .sorted(Comparator.comparing(mp -> mp.getMatch().getId()))
                                .map(mp -> new UserDataExport.MatchPick(mp.getMatch().getId(), mp.getHomeScore(),
                                        mp.getAwayScore(), mp.getPredictionSign(), mp.getPointsAwarded(),
                                        mp.getUpdatedAt()))
                                .toList()))
                .toList();

        var devices = pushSubscriptionRepository.findByUserIdIn(List.of(user.getId())).stream()
                .map(s -> new UserDataExport.PushDevice(s.getCreatedAt()))
                .toList();

        var notifications = pushNotificationLogRepository.findByUserIdOrderBySentAtDesc(user.getId()).stream()
                .map(n -> new UserDataExport.SentNotification(n.getTitle(), n.getBody(), n.getSentAt()))
                .toList();

        var passkeys = passkeyRepository.findByUserIdOrderByCreatedAtAsc(user.getId()).stream()
                .map(p -> new UserDataExport.PasskeyExport(p.getName(), p.getCreatedAt(), p.getLastUsedAt()))
                .toList();

        var boardGamePlayers = scoreTrackerPlayerRepository.findByUserIdOrderByLeagueIdAsc(user.getId());
        Map<Long, List<Long>> sidesByPlayer = boardGamePlayers.isEmpty() ? Map.of()
                : boardSidePlayerRepository.findByPlayerIdIn(
                                boardGamePlayers.stream().map(ScoreTrackerPlayer::getId).toList()).stream()
                        .collect(Collectors.groupingBy(BoardSidePlayer::getPlayerId,
                                Collectors.mapping(BoardSidePlayer::getSideId, Collectors.toList())));
        Map<Long, BoardMatchSide> sides = boardMatchSideRepository.findAllById(sidesByPlayer.values().stream()
                        .flatMap(List::stream).toList()).stream()
                .collect(Collectors.toMap(BoardMatchSide::getId, side -> side));
        Map<Long, BoardMatch> matches = boardMatchRepository.findAllById(sides.values().stream()
                        .map(BoardMatchSide::getMatchId).distinct().toList()).stream()
                .collect(Collectors.toMap(BoardMatch::getId, match -> match));
        Map<Long, String> gameNames = boardGameRepository.findAllById(matches.values().stream()
                        .map(BoardMatch::getGameId).distinct().toList()).stream()
                .collect(Collectors.toMap(BoardGame::getId, BoardGame::getName));
        // Sus respuestas a las quedadas (viene, no viene, quizá): solo las filas de sus propios jugadores.
        Map<Long, List<BoardNightPlayer>> answersByPlayer = boardGamePlayers.isEmpty() ? Map.of()
                : boardNightPlayerRepository.findByPlayerIdIn(
                                boardGamePlayers.stream().map(ScoreTrackerPlayer::getId).toList()).stream()
                        .collect(Collectors.groupingBy(BoardNightPlayer::getPlayerId));
        Map<Long, BoardNight> nights = boardNightRepository.findAllById(Stream.concat(
                        matches.values().stream().map(BoardMatch::getNightId),
                        answersByPlayer.values().stream().flatMap(List::stream).map(BoardNightPlayer::getNightId))
                        .distinct().toList()).stream()
                .collect(Collectors.toMap(BoardNight::getId, night -> night));
        var boardGames = boardGamePlayers.stream()
                .map(p -> {
                    List<BoardMatchSide> own = sidesByPlayer.getOrDefault(p.getId(), List.of()).stream()
                            .map(sides::get).filter(Objects::nonNull).toList();
                    // Reabierta, lo repartido a mano se guarda pero aún no cuenta.
                    int points = own.stream()
                            .filter(side -> matches.containsKey(side.getMatchId()) && !matches.get(side.getMatchId()).isPlaying())
                            .mapToInt(side -> side.getLeaguePoints() == null ? 0 : side.getLeaguePoints()).sum();
                    var played = own.stream()
                            .filter(side -> matches.containsKey(side.getMatchId()))
                            .sorted(Comparator.comparing(BoardMatchSide::getMatchId))
                            .map(side -> {
                                BoardMatch match = matches.get(side.getMatchId());
                                BoardNight night = nights.get(match.getNightId());
                                return new UserDataExport.BoardGameMatch(match.getId(), gameNames.get(match.getGameId()),
                                        night == null ? null : night.getPlayedOn(), match.getStatus(),
                                        match.getStartedAt(), match.isPlaying() ? null : match.getFinishedAt(),
                                        side.getFinalTotal(),
                                        side.getPlacement(), match.isPlaying() ? null : side.getLeaguePoints());
                            })
                            .toList();
                    var answers = answersByPlayer.getOrDefault(p.getId(), List.of()).stream()
                            .sorted(Comparator.comparing(BoardNightPlayer::getNightId))
                            .map(answer -> {
                                BoardNight night = nights.get(answer.getNightId());
                                return new UserDataExport.BoardNightAnswer(answer.getNightId(),
                                        night == null ? null : night.getPlayedOn(), answer.getAnswer());
                            })
                            .toList();
                    return new UserDataExport.BoardGamePlayer(p.getLeagueId(), p.getName(),
                            sidesByPlayer.getOrDefault(p.getId(), List.of()).size(), points, played, answers);
                })
                .toList();

        // El mismo jugador sirve en las ligas de póker: de cada torneo solo se copia su propia entrada.
        Map<Long, Long> playerByLeague = boardGamePlayers.stream()
                .collect(Collectors.toMap(ScoreTrackerPlayer::getLeagueId, ScoreTrackerPlayer::getId, (a, b) -> a));
        List<PokerSession> sessions = playerByLeague.isEmpty() ? List.of()
                : pokerSessionRepository.findByLeagueIdInOrderByScheduledOnAscClosedAtAscStartTimeAscIdAsc(playerByLeague.keySet());
        var pokerTournaments = sessions.stream()
                .map(session -> pokerEntry(session, playerByLeague.get(session.getLeagueId())))
                .filter(Objects::nonNull)
                .toList();

        var pokerSongs = pokerMusicRepository.findByAddedByOrderByIdAsc(user.getId()).stream()
                .map(m -> new UserDataExport.PokerSong(m.getLeagueId(), m.getTitle(), m.getChannel(), m.getVideoId(),
                        Instant.ofEpochMilli(m.getCreatedAt())))
                .toList();

        var leftLeagues = leaguePrizeLeaverRepository.findByPlayerKeyOrderById("u" + user.getId()).stream()
                .map(l -> new UserDataExport.LeftLeague(l.getLeagueId(), l.getName(), l.getJoinedAt(), l.getLeftAt(),
                        l.getPointsJson()))
                .toList();

        var cashMoves = leagueCashMoveRepository.findByPlayerKeyOrderById("u" + user.getId()).stream()
                .map(m -> new UserDataExport.CashMove(m.getLeagueId(), m.getAmountCents(), m.getCreatedAt()))
                .toList();

        var bans = leagueBanRepository.findByIdUserId(user.getId()).stream()
                .map(ban -> new UserDataExport.Ban(ban.getId().leagueId(), ban.getBannedAt()))
                .toList();

        var leftRounds = leftPickRepository.findByIdUserId(user.getId()).stream()
                .map(pick -> new UserDataExport.SurvivorLeftRound(pick.getId().getLeagueId(), pick.getId().getRound(),
                        pick.getMatchId(), pick.getSign()))
                .toList();

        return new UserDataExport(Instant.now(), profile, leagues, predictionExports, devices, notifications, passkeys,
                boardGames, pokerSongs, pokerTournaments, leftLeagues, leftRounds, cashMoves, bans);
    }

    /** La entrada de {@code playerId} en el torneo, o null si no está apuntado. */
    private static UserDataExport.PokerTournamentEntry pokerEntry(PokerSession session, long playerId) {
        PokerDTO.Entry entry = session.getEntries().stream()
                .filter(candidate -> candidate.playerId() == playerId).findFirst().orElse(null);
        if (entry == null) return null;
        if (session.getClosedAt() == null) {
            return new UserDataExport.PokerTournamentEntry(session.getLeagueId(), session.getId(),
                    session.getScheduledOn(), session.getStartedAt() == null ? "SCHEDULED" : "PLAYING",
                    entry.name(), entry.rebuys(), entry.addOns(), entry.finalChips(), null, null, null, null);
        }
        PokerDTO.Result result = PokerResults.of(session).stream()
                .filter(candidate -> candidate.playerId() == playerId).findFirst().orElseThrow();
        return new UserDataExport.PokerTournamentEntry(session.getLeagueId(), session.getId(),
                session.getScheduledOn(), "CLOSED", result.name(), result.rebuys(), result.addOns(),
                result.finalChips(), result.place(), result.paidCents(), result.prizeCents(), result.points());
    }
}
