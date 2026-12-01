package app.porrapp.service.account;

import app.porrapp.dto.UserDataExport;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.Prediction;
import app.porrapp.model.ScoreTrackerPlayer;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.model.BoardSidePlayer;
import app.porrapp.model.ScorerPick;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PasskeyRepository;
import app.porrapp.repository.PokerMusicRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.PushNotificationLogRepository;
import app.porrapp.repository.PushSubscriptionRepository;
import app.porrapp.repository.ScoreTrackerPlayerRepository;
import app.porrapp.repository.BoardMatchSideRepository;
import app.porrapp.repository.BoardSidePlayerRepository;
import app.porrapp.repository.ScorerPickRepository;
import app.porrapp.repository.UserAccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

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

    @Transactional(readOnly = true)
    public UserDataExport export(String email) {
        UserAccount user = userAccountRepository.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));

        var profile = new UserDataExport.Profile(user.getGoogleEmail(), user.getParticipantName(), user.getLinkedAt(),
                user.getLastActiveAt(), user.getAvatarKey() != null, user.isMatchRemindersEnabled(), user.isMemberJoinedAlertsEnabled(),
                user.isMatchdayFinishedAlertsEnabled(), user.getAndroidAppVersion(), user.getAndroidAppSeenAt());

        var leagues = membershipRepository.findByUserId(user.getId()).stream()
                .map(m -> new UserDataExport.LeagueMembership(m.getLeague().getId(), m.getLeague().getName(),
                        m.getRole(), m.getPaymentStatus(), m.getJoinedAt()))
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
        var boardGames = boardGamePlayers.stream()
                .map(p -> {
                    List<Long> own = sidesByPlayer.getOrDefault(p.getId(), List.of());
                    int points = own.stream().map(sides::get).filter(java.util.Objects::nonNull)
                            .mapToInt(side -> side.getLeaguePoints() == null ? 0 : side.getLeaguePoints()).sum();
                    return new UserDataExport.BoardGamePlayer(p.getLeagueId(), p.getName(), own.size(), points);
                })
                .toList();

        var pokerSongs = pokerMusicRepository.findByAddedByOrderByIdAsc(user.getId()).stream()
                .map(m -> new UserDataExport.PokerSong(m.getLeagueId(), m.getTitle(), m.getChannel(), m.getVideoId(),
                        Instant.ofEpochMilli(m.getCreatedAt())))
                .toList();

        return new UserDataExport(Instant.now(), profile, leagues, predictionExports, devices, notifications, passkeys,
                boardGames, pokerSongs);
    }
}
