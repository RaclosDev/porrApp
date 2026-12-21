package app.porrapp.service.league;

import app.porrapp.dto.LeaguePrizesConfig;
import app.porrapp.dto.LeaguePrizesResponse;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.LeaguePrizes;
import app.porrapp.repository.LeaguePrizesRepository;
import app.porrapp.repository.LeagueRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;

/** Calculadora de premios de una porra: la ven sus miembros y la configura quien la administra. */
@Service
@RequiredArgsConstructor
public class LeaguePrizesService {

    private final LeagueRepository leagueRepository;
    private final LeaguePrizesRepository prizesRepository;
    private final LeagueService leagueService;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public LeaguePrizesResponse get(Long leagueId, String email) {
        leagueService.assertCanView(leagueId, email);
        return new LeaguePrizesResponse(prizesRepository.findById(leagueId)
                .map(prizes -> objectMapper.readValue(prizes.getConfigJson(), LeaguePrizesConfig.class))
                .orElse(null));
    }

    @Transactional
    public LeaguePrizesResponse save(Long leagueId, LeaguePrizesConfig config, String email) {
        League league = LeagueAdmins.require(leagueRepository, leagueId, email,
                "Solo quien administra la liga puede cambiar los premios.");
        if (league.isPublicLeague()) {
            throw BusinessException.badRequest("Una liga pública no puede tener premios");
        }
        prizesRepository.save(new LeaguePrizes(leagueId, objectMapper.writeValueAsString(config), Instant.now()));
        return new LeaguePrizesResponse(config);
    }

    /** Quita la calculadora de la liga; repetirlo no falla. */
    @Transactional
    public void remove(Long leagueId, String email) {
        LeagueAdmins.require(leagueRepository, leagueId, email,
                "Solo quien administra la liga puede cambiar los premios.");
        prizesRepository.deleteById(leagueId);
    }
}
