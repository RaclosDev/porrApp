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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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

    /**
     * Quita a una persona de las listas de quién no pone dinero, al borrar su cuenta. La lista vacía se queda:
     * dice que desde ese pago ponen todos.
     */
    @Transactional
    public void forgetUser(Long userId) {
        String key = "u" + userId;
        for (LeaguePrizes prizes : prizesRepository.findByConfigJsonContaining('"' + key + '"')) {
            LeaguePrizesConfig config = objectMapper.readValue(prizes.getConfigJson(), LeaguePrizesConfig.class);
            Map<String, List<String>> excluded = new LinkedHashMap<>();
            config.excluded().forEach((round, keys) -> excluded.put(round,
                    keys.stream().filter(other -> !other.equals(key)).toList()));
            prizes.setConfigJson(objectMapper.writeValueAsString(new LeaguePrizesConfig(config.feeCents(),
                    config.roundsPerPayment(), config.fromRound(), config.toRound(), config.roundPercent(),
                    config.shares(), excluded)));
            prizesRepository.save(prizes);
        }
    }

    /** Quita la calculadora de la liga; repetirlo no falla. */
    @Transactional
    public void remove(Long leagueId, String email) {
        LeagueAdmins.require(leagueRepository, leagueId, email,
                "Solo quien administra la liga puede cambiar los premios.");
        prizesRepository.deleteById(leagueId);
    }
}
