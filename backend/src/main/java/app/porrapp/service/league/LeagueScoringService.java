package app.porrapp.service.league;

import app.porrapp.service.prediction.DrawnKnockout;
import app.porrapp.service.prediction.MatchPointsService;
import app.porrapp.service.prediction.PredictableBracket;
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.exception.BusinessException;
import app.porrapp.dto.LeagueScoringDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.scoring.ScoringRuleSet;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;


/**
 * Reglas de puntuación que el administrador de cada liga fija para su edición activa.
 * <p>
 * Cambiarlas vuelve a puntuar los partidos ya jugados de la edición e invalida las puntuaciones
 * guardadas de sus porras, de modo que la clasificación se recalcula con las reglas nuevas.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class LeagueScoringService {

    private final LeagueRepository leagueRepository;
    private final EditionRepository editionRepository;
    private final LeagueService leagueService;
    private final MatchPointsService matchPointsService;
    private final ScoreInvalidationService scoreInvalidationService;
    private final MatchRepository matchRepository;
    private final app.porrapp.service.formulaone.GrandPrixScoringService grandPrixScoringService;

    /**
     * Puntuación de la liga. La de una liga pública la ve cualquiera; la de una privada, solo para sus miembros.
     *
     * @throws BusinessException si la liga o su edición activa no existen o el usuario no puede verla
     */
    @Transactional(readOnly = true)
    public LeagueScoringDTO getScoring(Long leagueId, String email) {
        League league = findLeague(leagueId);
        leagueService.assertCanView(leagueId, email);
        Edition edition = activeEdition(leagueId);
        return LeagueScoringDTO.of(edition, canEdit(league, email), bracketRounds(edition));
    }

    /** Cambia las reglas sin comprobar cuáles había: la liga se está creando. */
    @Transactional
    public LeagueScoringDTO updateScoring(Long leagueId, ScoringRuleSet rules, String email) {
        return updateScoring(leagueId, rules, null, email);
    }

    /**
     * Cambia las reglas de la edición activa. Si cambian, vuelve a puntuar los partidos terminados
     * e invalida las puntuaciones guardadas para que la clasificación se recalcule.
     *
     * @param seen las reglas que veía quien las cambia (nombre y valor), o null si no lo dice: si otro
     *             administrador las ha cambiado mientras tanto, no se pisan
     * @throws BusinessException si no es el administrador, las reglas no son válidas o ya no son las que veía
     */
    @Transactional
    public LeagueScoringDTO updateScoring(Long leagueId, ScoringRuleSet rules, JsonNode seen, String email) {
        // Con la liga bloqueada: dos administradores que guardan a la vez van de uno en uno.
        League league = leagueRepository.findWithLockById(leagueId)
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
        LeagueAdmins.require(league, email, "Solo el administrador de la liga puede cambiar la puntuación.");
        if (rules == null) {
            throw BusinessException.badRequest("Faltan las reglas de puntuación.");
        }
        rules.validate();

        Edition edition = activeEdition(leagueId);
        String newRules = rules.toJson();
        ScoringRuleSet current = ScoringRuleSet.forEdition(edition);
        if (!newRules.equals(current.toJson())) {
            if (!current.matches(seen)) {
                throw BusinessException.conflict(
                        "Otro administrador ha cambiado la puntuación. Revísala y vuelve a guardar.");
            }
            edition.setScoringRulesJson(newRules);
            editionRepository.save(edition);
            int rescored = app.porrapp.model.PoolFormat.isRaceBased(edition.getPoolFormat())
                    ? grandPrixScoringService.rescoreEdition(edition)
                    : matchPointsService.rescoreEdition(edition);
            int invalidated = scoreInvalidationService.invalidateEdition(edition.getId());
            log.info("Puntuación de la liga {} cambiada: {} pronósticos de partido repuntuados y {} porras por recalcular",
                    leagueId, rescored, invalidated);
        }
        return LeagueScoringDTO.of(edition, true, bracketRounds(edition));
    }

    /** Rondas del cuadro propio que pronostica la liga; 0 si aún no tiene cruces y null si no juega uno. */
    private Integer bracketRounds(Edition edition) {
        if (!PredictableBracket.applies(edition) || DrawnKnockout.applies(edition)) return null;
        var rounds = PredictableBracket.rounds(edition.getCompetition(),
                matchRepository.findByCompetitionId(edition.getCompetition().getId()));
        if (rounds.isEmpty()) return 0;
        // Las rondas siguientes se crean al ir pasando los equipos, pero se pronostican y suman desde el principio.
        int played = 1;
        for (int ties = rounds.getFirst().size(); ties > 1; ties = (ties + 1) / 2) played++;
        return Math.max(played, rounds.size());
    }

    private League findLeague(Long leagueId) {
        return leagueRepository.findById(leagueId)
                .orElseThrow(() -> BusinessException.notFound("Liga no encontrada"));
    }

    private Edition activeEdition(Long leagueId) {
        return editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .orElseThrow(() -> BusinessException.notFound("La liga no tiene una edición activa"));
    }

    private static boolean canEdit(League league, String email) {
        return isAdmin(league, email);
    }

    private static boolean isAdmin(League league, String email) {
        return league != null && league.isAdmin(email);
    }
}
