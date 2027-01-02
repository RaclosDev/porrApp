package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.SeasonPhase;
import app.porrapp.service.prediction.CustomCompetitionService;
import app.porrapp.service.prediction.MatchSelectionService;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Crea una liga ya configurada: normas, cuota, puntuación y cierre de predicciones en la misma
 * transacción que la liga. Si algún ajuste no es válido no se crea nada, y cada ajuste pasa por
 * las mismas comprobaciones que cuando el administrador lo cambia después.
 */
@Service
@RequiredArgsConstructor
public class LeagueSetupService {

    private final LeagueService leagueService;
    private final LeagueScoringService leagueScoringService;
    private final CustomCompetitionService customCompetitionService;
    private final MatchSelectionService matchSelectionService;
    private final LeaguePrizesService leaguePrizesService;

    @Transactional
    // Lo que vacían los métodos de dentro es antes de confirmar: otra lectura guardaría la lista sin la liga.
    @CacheEvict(value = {"userGroups", "groupById", "groupByCode", "leaderboard"}, allEntries = true)
    public League create(NewLeague request, LeagueSetup setup) {
        // Repetir la creación (doble clic o reintento) devuelve la liga sin volver a configurarla.
        boolean repeated = request.creationKey() != null
                && leagueService.findCreatedWithKey(request.adminEmail(), request.creationKey()).isPresent();
        if (setup != null && setup.lockDate() != null && setup.lockMode() != PredictionLockMode.FIXED_DATE) {
            throw BusinessException.badRequest("La fecha de cierre (lockDate) solo vale con lockMode FIXED_DATE");
        }
        League league = leagueService.createLeague(request);
        if (repeated) return league;
        if (setup == null || setup.lockMode() == null) {
            customCompetitionService.applyDefaultLock(league.getId());
        }
        if (setup == null || setup.isEmpty()) {
            return league;
        }

        Long id = league.getId();
        String email = request.adminEmail();
        if (setup.hasLeagueFields()) {
            league = leagueService.updateLeague(id, null, setup.rules(),
                    Boolean.TRUE.equals(setup.entryFee()) ? Boolean.TRUE : null, email);
        }
        if (setup.scoring() != null) {
            leagueScoringService.updateScoring(id, setup.scoring(), email);
        }
        if (setup.lockMode() != null) {
            customCompetitionService.setLockConfig(id, email, setup.lockMode(), setup.lockOffsetMinutes(),
                    setup.lockDate());
        }
        if (setup.matchSelection() != null) {
            matchSelectionService.update(id, email, setup.matchSelection());
        }
        if (setup.roundFeeCents() != null) {
            if (!playsRounds(request)) {
                throw BusinessException.badRequest("Solo una liga por jornadas se puede pagar por jornadas");
            }
            leaguePrizesService.startByRound(league, setup.roundFeeCents());
        }
        return league;
    }

    private static boolean playsRounds(NewLeague request) {
        return request.poolFormat() == PoolFormat.MATCH_DAY || request.poolFormat() == PoolFormat.SEASON
                && request.seasonPhases() != null && request.seasonPhases().contains(SeasonPhase.MATCHDAYS);
    }
}
