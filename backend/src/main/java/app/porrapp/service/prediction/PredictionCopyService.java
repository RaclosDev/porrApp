package app.porrapp.service.prediction;

import app.porrapp.dto.MatchPredictionItemDTO;
import app.porrapp.dto.MatchdayFixturePredictionDTO;
import app.porrapp.dto.PredictionCopyTargetDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Edition;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.UserAccount;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.UserAccountRepository;
import app.porrapp.scoring.TennisScoring;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Lleva las predicciones propias de una jornada a otra liga del usuario con los mismos partidos. Solo rellena
 * huecos: ni pisa lo que ya hay ni toca un partido cerrado.
 */
@Service
@RequiredArgsConstructor
public class PredictionCopyService {

    private final MatchPredictionService matchPredictionService;
    private final MatchSelectionService matchSelectionService;
    private final EditionRepository editionRepository;
    private final MembershipRepository membershipRepository;
    private final PredictionRepository predictionRepository;
    private final UserAccountRepository userAccountRepository;

    /** Las otras ligas del usuario en las que hay algo que rellenar con sus predicciones de esa jornada. */
    @Transactional(readOnly = true)
    public List<PredictionCopyTargetDTO> targets(String email, Long fromGroupId, String round) {
        UserAccount user = requireUser(email);
        Edition from = requireLeague(user, fromGroupId);
        List<Long> others = membershipRepository.findByUserId(user.getId()).stream()
                .map(membership -> membership.getId().getLeagueId())
                .filter(id -> !id.equals(fromGroupId)).toList();
        if (others.isEmpty() || !shares(from)) return List.of();

        List<Edition> candidates = editionRepository.findByLeagueIdInAndStatus(others, "ACTIVE").stream()
                .filter(to -> compatible(from, to)).toList();
        if (candidates.isEmpty()) return List.of();
        List<MatchdayFixturePredictionDTO> picks = picksOf(email, fromGroupId, round);
        List<PredictionCopyTargetDTO> targets = new ArrayList<>();
        for (Edition to : picks.isEmpty() ? List.<Edition>of() : candidates) {
            int count = missing(email, picks, from, to, round).size();
            if (count > 0) {
                targets.add(new PredictionCopyTargetDTO(to.getLeague().getId(), to.getLeague().getName(), count));
            }
        }
        return targets;
    }

    /** Copia lo que falte en la liga de destino y dice cuántas predicciones se han copiado. */
    @Transactional
    public int copy(String email, Long fromGroupId, Long toGroupId, String round) {
        UserAccount user = requireUser(email);
        Edition from = requireLeague(user, fromGroupId);
        Edition to = requireLeague(user, toGroupId);
        if (fromGroupId.equals(toGroupId) || !shares(from) || !compatible(from, to)) {
            throw BusinessException.badRequest("Esas ligas no comparten partidos.");
        }
        // Antes de mirar qué falta: así no se pisa una predicción que se esté guardando desde otro móvil.
        predictionRepository.lockForSaving(user.getId(), to.getId());
        List<MatchPredictionItemDTO> items = missing(email, picksOf(email, fromGroupId, round), from, to, round);
        return items.isEmpty() ? 0 : matchPredictionService.saveMatchdayPredictions(email, toGroupId, items);
    }

    /** Las predicciones del usuario en la jornada, sin las de partidos terminados. */
    private List<MatchdayFixturePredictionDTO> picksOf(String email, Long groupId, String round) {
        return matchPredictionService.getMatchdayFixtures(email, groupId, round).stream()
                .filter(fixture -> fixture.getPredSign() != null && !Boolean.TRUE.equals(fixture.getFinished()))
                .toList();
    }

    private List<MatchPredictionItemDTO> missing(String email, List<MatchdayFixturePredictionDTO> picks,
                                                 Edition from, Edition to, String round) {
        if (picks.isEmpty()) return List.of();
        // En una liga de varias competiciones la jornada es la semana, y no se llama igual que en la otra.
        String sameRound = from.isMultiCompetition() || to.isMultiCompetition() ? null : round;
        Map<Long, MatchdayFixturePredictionDTO> open = new HashMap<>();
        for (MatchdayFixturePredictionDTO fixture
                : matchPredictionService.getMatchdayFixtures(email, to.getLeague().getId(), sameRound)) {
            if (!fixture.isLocked() && fixture.getPredSign() == null && fixture.getPredHomeScore() == null) {
                open.put(fixture.getMatchId(), fixture);
            }
        }
        return picks.stream().map(pick -> toItem(pick, open.get(pick.getMatchId()))).filter(Objects::nonNull).toList();
    }

    /** La predicción con las reglas del destino; null si allí no cabe. El marcador es opcional en todas. */
    private static MatchPredictionItemDTO toItem(MatchdayFixturePredictionDTO pick, MatchdayFixturePredictionDTO target) {
        if (target == null) return null;
        boolean hasScore = pick.getPredHomeScore() != null && pick.getPredAwayScore() != null;
        // Una serie o una pelea pueden cambiar de formato después de predecirlas: entonces va solo el ganador.
        boolean withScore = hasScore && (target.isScorePick() || target.getSetsToWin() != null
                && TennisScoring.validSets(pick.getPredHomeScore(), pick.getPredAwayScore(), target.getSetsToWin()));
        Integer rounds = target.getFight() != null ? target.getFight().getScheduledRounds() : null;
        boolean withRound = pick.getPredRound() != null && (rounds == null || pick.getPredRound() <= rounds);
        return MatchPredictionItemDTO.builder()
                .matchId(pick.getMatchId())
                .homeScore(withScore ? pick.getPredHomeScore() : null)
                .awayScore(withScore ? pick.getPredAwayScore() : null)
                .sign(pick.getPredSign())
                .method(pick.getPredMethod())
                .round(withRound ? pick.getPredRound() : null)
                .build();
    }

    /** Se predice partido a partido; en superviviente cada elección gasta un equipo y no se puede copiar. */
    private static boolean shares(Edition edition) {
        return edition.getPoolFormat() != PoolFormat.SURVIVOR && MatchPredictionService.takesMatchPredictions(edition);
    }

    private boolean compatible(Edition from, Edition to) {
        return shares(to) && !to.isLocked() && !Collections.disjoint(
                MatchSelectionService.competitionIds(matchSelectionService, from),
                MatchSelectionService.competitionIds(matchSelectionService, to));
    }

    private UserAccount requireUser(String email) {
        if (email == null || email.isBlank()) throw BusinessException.forbidden("Usuario no autenticado");
        return userAccountRepository.findByGoogleEmail(email)
                .orElseThrow(() -> BusinessException.notFound("Usuario no encontrado"));
    }

    /** La liga, solo si el usuario es miembro: también en las públicas, que si no se podrían rellenar desde fuera. */
    private Edition requireLeague(UserAccount user, Long groupId) {
        if (groupId == null || !membershipRepository.existsById(new Membership.MembershipId(user.getId(), groupId))) {
            throw BusinessException.forbidden("No perteneces a esa liga.");
        }
        return editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("No se encontró una edición activa para esta liga"));
    }
}
