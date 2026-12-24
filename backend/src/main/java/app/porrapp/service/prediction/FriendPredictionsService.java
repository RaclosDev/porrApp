package app.porrapp.service.prediction;

import app.porrapp.dto.MatchdayFriendPredictionDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.UserAccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Lo que han pronosticado los demás de la liga en un partido, que no se enseña hasta que cierra. */
@Service
@RequiredArgsConstructor
public class FriendPredictionsService {

    /** Primero quien pregunta, después por puntos y, a igualdad, por nombre. */
    private static final Comparator<MatchdayFriendPredictionDTO> CALLER_THEN_POINTS =
            Comparator.comparing(MatchdayFriendPredictionDTO::isCaller, Comparator.reverseOrder())
                    .thenComparing(MatchdayFriendPredictionDTO::getPointsAwarded,
                            Comparator.nullsLast(Comparator.reverseOrder()))
                    .thenComparing(MatchdayFriendPredictionDTO::getParticipantName, String.CASE_INSENSITIVE_ORDER);

    private final MatchRepository matchRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final UserAccountRepository userAccountRepository;
    private final EditionRepository editionRepository;
    private final MembershipRepository membershipRepository;
    private final MatchSelectionService matchSelectionService;

    /**
     * Devuelve las predicciones de todos los miembros del grupo para un partido específico.
     * Si el partido está abierto, los resultados de otros usuarios permanecen ocultos para evitar copias.
     */
    @Transactional(readOnly = true)
    public List<MatchdayFriendPredictionDTO> getFriendPredictionsForMatch(String email, Long groupId, Long matchId) {
        if (groupId == null || matchId == null) {
            throw BusinessException.badRequest("El grupo y el partido son obligatorios");
        }
        Match match = matchRepository.findById(matchId)
                .orElseThrow(() -> BusinessException.notFound("Partido no encontrado"));
        Edition edition = editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null);
        UserAccount caller = email == null || email.isBlank() ? null
                : userAccountRepository.findByGoogleEmail(email).orElse(null);

        boolean publicLeague = edition != null && edition.getLeague() != null && edition.getLeague().isPublicLeague();
        if (!publicLeague && (caller == null
                || !membershipRepository.existsById(new Membership.MembershipId(caller.getId(), groupId)))) {
            throw BusinessException.forbidden("No perteneces a esta liga privada.");
        }

        boolean closed = MatchdayLock.closure(edition, match, lockAt(edition, match), Instant.now()).isClosed();

        Map<Long, UserAccount> players = new LinkedHashMap<>();
        for (Membership membership : membershipRepository.findByLeagueId(groupId)) {
            if (membership.getUser() != null) players.put(membership.getUser().getId(), membership.getUser());
        }
        Map<Long, MatchPrediction> predictions = new HashMap<>();
        for (MatchPrediction prediction : matchPredictionRepository.findFriendsByMatchAndLeague(matchId, groupId)) {
            UserAccount user = prediction.getPrediction().getUser();
            if (user == null) continue;
            predictions.put(user.getId(), prediction);
            players.putIfAbsent(user.getId(), user);
        }

        return players.values().stream()
                .map(player -> toDto(player, predictions.get(player.getId()),
                        caller != null && caller.getId().equals(player.getId()), closed))
                .sorted(CALLER_THEN_POINTS)
                .toList();
    }

    /** Cuándo cierra el partido en esta liga: con su jornada si la liga predice por partidos, o al empezar. */
    private Instant lockAt(Edition edition, Match match) {
        if (edition == null || !PoolFormat.takesMatchPredictions(edition.getPoolFormat())
                || !MatchSelectionService.seasonMatchday(edition, match)) {
            return LockHistory.ownLock(match, edition, 0);
        }
        List<Match> calendar = MatchdayLock.needsWholeCalendar(edition) && match.getCompetition() != null
                ? MatchSelectionService.leagueCalendar(matchSelectionService, edition, matchRepository::findByCompetitionId)
                : List.of(match);
        return MatchdayLock.lockTimes(edition, List.of(match), calendar).get(match.getId());
    }

    private static MatchdayFriendPredictionDTO toDto(UserAccount player, MatchPrediction prediction, boolean caller,
                                                     boolean closed) {
        var dto = MatchdayFriendPredictionDTO.builder()
                .userId(player.getId())
                .participantName(player.getParticipantName() != null ? player.getParticipantName() : "Anónimo")
                .avatarUrl(player.getAvatarUrl())
                .caller(caller)
                .hasPredicted(prediction != null);
        if (prediction == null) {
            return dto.scoringDetails(closed ? "Sin predicción (0 pts)" : "Predicción pendiente").build();
        }
        dto.updatedAt(prediction.getUpdatedAt() != null ? prediction.getUpdatedAt() : prediction.getCreatedAt());
        if (!closed && !caller) {
            return dto.scoringDetails("Predicción oculta hasta el pitido inicial").build();
        }
        return dto.homeScore(prediction.getHomeScore())
                .awayScore(prediction.getAwayScore())
                .sign(prediction.getPredictionSign())
                .method(prediction.getPredictedMethod())
                .round(prediction.getPredictedRound())
                .pointsAwarded(prediction.getPointsAwarded())
                .isExactScore(prediction.getIsExactScore())
                .isCorrectSign(prediction.getIsCorrectSign())
                .scoringDetails(prediction.getScoringDetails())
                .build();
    }
}
