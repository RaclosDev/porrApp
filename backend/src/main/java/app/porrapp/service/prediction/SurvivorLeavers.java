package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.Membership;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.repository.SurvivorSpentLifeRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

/** Salir de una liga superviviente (o ser expulsado) y volver a entrar no devuelve las vidas gastadas. */
@Service
@RequiredArgsConstructor
public class SurvivorLeavers {

    private final EditionRepository editionRepository;
    private final PredictionRepository predictionRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final MatchRepository matchRepository;
    private final MembershipRepository membershipRepository;
    private final SurvivorSpentLifeRepository spentLifeRepository;

    /** Guarda las jornadas que no ha ganado hasta ahora. Hay que llamarlo antes de borrar su porra y su alta. */
    @Transactional
    public void remember(Long leagueId, Long userId) {
        Edition edition = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE").orElse(null);
        if (edition == null || edition.getPoolFormat() != PoolFormat.SURVIVOR || edition.getCompetition() == null) return;

        Prediction prediction = predictionRepository.findByUserIdAndEditionLeagueId(userId, leagueId).orElse(null);
        List<MatchPrediction> picks = prediction == null ? List.of()
                : matchPredictionRepository.findWithMatchByPredictionIdIn(List.of(prediction.getId()));
        Instant startAt = membershipRepository.findById(new Membership.MembershipId(userId, leagueId))
                .map(Membership::getJoinedAt)
                .orElse(prediction != null ? prediction.getCreatedAt() : null);
        List<Match> calendar = matchRepository.findByCompetitionId(edition.getCompetition().getId());
        spentLifeRepository.saveAll(SurvivorRules.notWon(leagueId, userId, picks, calendar, startAt, Instant.now(),
                SurvivorRules.Settings.of(edition), SurvivorRules.locks(edition, calendar),
                spentLifeRepository.findByIdLeagueIdAndIdUserId(leagueId, userId)));
    }
}
