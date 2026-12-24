package app.porrapp.service.league;

import app.porrapp.dto.LeaguePrizesConfig;
import app.porrapp.dto.LeaguePrizesResponse;
import app.porrapp.dto.MatchdayPointsDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.League;
import app.porrapp.model.LeaguePrizeLeaver;
import app.porrapp.model.LeaguePrizes;
import app.porrapp.model.Membership;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.LeaguePrizeLeaverRepository;
import app.porrapp.repository.LeaguePrizesRepository;
import app.porrapp.repository.LeagueRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.service.prediction.LeaderboardService;
import app.porrapp.service.prediction.MatchdayBreakdownService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** Calculadora de premios de una porra: la ven sus miembros y la configura quien la administra. */
@Service
@RequiredArgsConstructor
public class LeaguePrizesService {

    private final LeagueRepository leagueRepository;
    private final LeaguePrizesRepository prizesRepository;
    private final LeaguePrizeLeaverRepository leaverRepository;
    private final MembershipRepository membershipRepository;
    private final EditionRepository editionRepository;
    private final LeagueService leagueService;
    private final LeagueClosure leagueClosure;
    private final LeaderboardService leaderboardService;
    private final MatchdayBreakdownService matchdayBreakdownService;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public LeaguePrizesResponse get(Long leagueId, String email) {
        leagueService.assertCanView(leagueId, email);
        return prizesRepository.findById(leagueId)
                .map(prizes -> new LeaguePrizesResponse(configOf(prizes), versionOf(prizes), leaversOf(leagueId)))
                .orElseGet(() -> new LeaguePrizesResponse(null, 0, List.of()));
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
        return new LeaguePrizesResponse(next, versionOf(prizes), leaversOf(leagueId));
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
     * Apunta a quien se va de una liga con premios, para que los pagos que ya han acabado no cambien. Hay que
     * llamarlo antes de borrar sus predicciones y su alta. No guarda nada de quien no ha jugado ningún pago: el que
     * nunca ha pagado o se va sin ninguna jornada acabada.
     */
    @Transactional
    public void rememberLeaver(Long leagueId, Long userId) {
        if (!prizesRepository.existsById(leagueId)) return;
        Membership member = membershipRepository.findById(new Membership.MembershipId(userId, leagueId)).orElse(null);
        ParticipantScoreDTO row = leaderboardService.getLeaderboard(leagueId).stream()
                .filter(score -> userId.equals(score.getUserId())).findFirst().orElse(null);
        if (member == null || row == null || row.isPending() && member.getUnpaidSince() == null) return;

        Map<String, Integer> points = new HashMap<>();
        for (MatchdayPointsDTO matchday : matchdayBreakdownService.getMatchdayBreakdown(leagueId)) {
            if (matchday.isFinished()) {
                points.put(matchday.getLabel(), row.getId() == null ? 0
                        : matchday.getPointsByPrediction().getOrDefault(row.getId(), 0));
            }
        }
        boolean finished = editionRepository.findByLeagueIdAndStatus(leagueId, "ACTIVE")
                .filter(edition -> leagueClosure.isFinished(edition, Instant.now())).isPresent();
        if (finished) points.put("", row.getTotal());
        if (points.isEmpty()) return;
        leaverRepository.save(LeaguePrizeLeaver.builder()
                .leagueId(leagueId)
                .playerKey("u" + userId)
                .name(row.getName() == null ? "Anónimo" : row.getName())
                .joinedAt(member.getJoinedAt())
                .leftAt(Instant.now())
                .unpaidSince(row.isPending() ? member.getUnpaidSince() : null)
                .paidSince(row.isPending() ? member.getPaidSince() : null)
                .unpaidBefore(row.isPending() ? member.getUnpaidBefore() : null)
                .pointsJson(objectMapper.writeValueAsString(points))
                .build());
    }

    private List<LeaguePrizesResponse.Leaver> leaversOf(Long leagueId) {
        return leaverRepository.findByLeagueIdOrderByIdDesc(leagueId).stream()
                .map(leaver -> new LeaguePrizesResponse.Leaver(leaver.getPlayerKey(), leaver.getName(),
                        leaver.getJoinedAt(), leaver.getUnpaidSince(), leaver.getPaidSince(), leaver.getUnpaidBefore(),
                        objectMapper.readValue(leaver.getPointsJson(), new TypeReference<Map<String, Integer>>() {})))
                .toList();
    }

    /**
     * Al borrar una cuenta, en los premios no queda nada que lleve a ella. Donde cuenta en pagos acabados se queda
     * sin nombre y con otra clave, también en las listas de quién no pone dinero; en las demás ligas sale de esas
     * listas. La lista vacía se queda: dice que desde ese pago ponen todos.
     */
    @Transactional
    public void forgetUser(Long userId) {
        String key = "u" + userId;
        Map<Long, String> newKeys = new HashMap<>();
        for (LeaguePrizeLeaver leaver : leaverRepository.findByPlayerKeyOrderById(key)) {
            // El 0 delante la distingue de la clave de una predicción. Si se fue varias veces, es la misma en todas.
            leaver.setPlayerKey(newKeys.computeIfAbsent(leaver.getLeagueId(), id -> "p0" + leaver.getId()));
            leaver.setName("Cuenta borrada");
            leaverRepository.save(leaver);
        }
        for (LeaguePrizes prizes : prizesRepository.findByConfigJsonContaining('"' + key + '"')) {
            LeaguePrizesConfig config = configOf(prizes);
            String newKey = newKeys.get(prizes.getLeagueId());
            Map<String, List<String>> excluded = new LinkedHashMap<>();
            config.excluded().forEach((round, keys) -> excluded.put(round,
                    keys.stream().map(other -> other.equals(key) ? newKey : other).filter(Objects::nonNull).toList()));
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
