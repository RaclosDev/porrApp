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
        return prizesRepository.findById(leagueId)
                .map(prizes -> new LeaguePrizesResponse(configOf(prizes), versionOf(prizes)))
                .orElseGet(() -> new LeaguePrizesResponse(null, 0));
    }

    /** @param version la que tenían los premios al abrirlos; null si no se sabe, y entonces no se comprueba */
    @Transactional
    public LeaguePrizesResponse save(Long leagueId, LeaguePrizesConfig config, Long version, String email) {
        League league = LeagueAdmins.require(leagueRepository, leagueId, email,
                "Solo quien administra la liga puede cambiar los premios.");
        if (league.isPublicLeague()) {
            throw BusinessException.badRequest("Una liga pública no puede tener premios");
        }
        // La liga se bloquea para que dos guardados a la vez vayan uno detrás de otro, también el primero.
        leagueRepository.findWithLockById(leagueId);
        LeaguePrizes saved = prizesRepository.findById(leagueId).orElse(null);
        if (version != null && version != versionOf(saved)) {
            throw BusinessException.conflict("Otra persona ha cambiado los premios. Revisa y guarda de nuevo.");
        }
        // La web de antes no manda lo que valía en los pagos terminados: se conserva lo que hay.
        LeaguePrizesConfig next = config.previous() == null && saved != null
                ? config.withPrevious(configOf(saved).previous())
                : config;
        LeaguePrizes prizes = prizesRepository.save(
                new LeaguePrizes(leagueId, objectMapper.writeValueAsString(next), nextUpdate(saved)));
        return new LeaguePrizesResponse(next, versionOf(prizes));
    }

    /**
     * Lleva a una liga repetida cómo se juega el bote. Las jornadas, quién no pagaba y los pagos ya hechos eran
     * de la temporada pasada y no se llevan.
     *
     * @param byRounds si la liga nueva puntúa por jornadas; si no, se paga una vez y el bote se reparte al acabar
     */
    @Transactional
    public void copyTerms(Long fromLeagueId, Long toLeagueId, boolean byRounds) {
        prizesRepository.findById(fromLeagueId).map(this::configOf).ifPresent(old -> {
            LeaguePrizesConfig terms = new LeaguePrizesConfig(old.feeCents(), byRounds ? old.roundsPerPayment() : null,
                    null, null, byRounds ? old.roundPercent() : 0, old.shares(), null, null);
            prizesRepository.save(new LeaguePrizes(toLeagueId, objectMapper.writeValueAsString(terms), nextUpdate(null)));
        });
    }

    private LeaguePrizesConfig configOf(LeaguePrizes prizes) {
        return objectMapper.readValue(prizes.getConfigJson(), LeaguePrizesConfig.class);
    }

    private static long versionOf(LeaguePrizes prizes) {
        return prizes == null ? 0 : prizes.getUpdatedAt().toEpochMilli();
    }

    /** Ahora, y siempre al menos un milisegundo después del último cambio: es la versión de los premios. */
    private static Instant nextUpdate(LeaguePrizes saved) {
        return Instant.ofEpochMilli(Math.max(System.currentTimeMillis(), versionOf(saved) + 1));
    }

    /**
     * Quita a una persona de las listas de quién no pone dinero, al borrar su cuenta. La lista vacía se queda:
     * dice que desde ese pago ponen todos.
     */
    @Transactional
    public void forgetUser(Long userId) {
        String key = "u" + userId;
        for (LeaguePrizes prizes : prizesRepository.findByConfigJsonContaining('"' + key + '"')) {
            LeaguePrizesConfig config = configOf(prizes);
            Map<String, List<String>> excluded = new LinkedHashMap<>();
            config.excluded().forEach((round, keys) -> excluded.put(round,
                    keys.stream().filter(other -> !other.equals(key)).toList()));
            prizes.setConfigJson(objectMapper.writeValueAsString(new LeaguePrizesConfig(config.feeCents(),
                    config.roundsPerPayment(), config.fromRound(), config.toRound(), config.roundPercent(),
                    config.shares(), excluded, config.previous())));
            prizes.setUpdatedAt(nextUpdate(prizes));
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
