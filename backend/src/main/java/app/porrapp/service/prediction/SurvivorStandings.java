package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.Membership;
import app.porrapp.model.SurvivorSpentLife;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.SurvivorSpentLifeRepository;
import lombok.RequiredArgsConstructor;

import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Situación de cada porra superviviente con todo el calendario de su competición, para contar también las
 * jornadas sin elegir. Vale para un cálculo: carga una sola vez cada calendario y los miembros de cada liga.
 */
@RequiredArgsConstructor
final class SurvivorStandings {

    private final MatchRepository matchRepository;
    private final MembershipRepository membershipRepository;
    private final SurvivorSpentLifeRepository spentLifeRepository;
    private final Map<Long, List<Match>> calendars = new HashMap<>();
    /** Cierres de cada liga: son los mismos para todos sus miembros. */
    private final Map<Edition, Map<Long, Instant>> locks = new IdentityHashMap<>();
    /** Cuándo entró cada persona en cada liga. */
    private final Map<Long, Map<Long, Instant>> joined = new HashMap<>();
    /** Lo que ya gastó en cada liga quien salió y ha vuelto. */
    private final Map<Long, Map<Long, List<SurvivorSpentLife>>> spent = new HashMap<>();
    private final Instant now = Instant.now();

    /** @param fallbackStart desde cuándo cuenta si no consta cuándo entró en la liga */
    SurvivorRules.Standing of(Edition edition, Long userId, Instant fallbackStart, List<MatchPrediction> picks) {
        Long competitionId = edition.getCompetition() != null ? edition.getCompetition().getId() : null;
        List<Match> calendar = competitionId == null ? List.of()
                : calendars.computeIfAbsent(competitionId, matchRepository::findByCompetitionId);
        Instant startAt = fallbackStart;
        List<SurvivorSpentLife> spentLives = List.of();
        if (userId != null && edition.getLeague() != null && edition.getLeague().getId() != null) {
            startAt = joined.computeIfAbsent(edition.getLeague().getId(), this::joinedAt)
                    .getOrDefault(userId, fallbackStart);
            spentLives = spent.computeIfAbsent(edition.getLeague().getId(), this::spentLives)
                    .getOrDefault(userId, List.of());
        }
        return SurvivorRules.standing(picks, calendar, startAt, now, SurvivorRules.Settings.of(edition),
                locks.computeIfAbsent(edition, key -> SurvivorRules.locks(key, calendar)), spentLives);
    }

    /** El siguiente cierre de las ligas miradas: hasta entonces nadie más cae por no elegir. Null si no queda ninguno. */
    Instant nextLock() {
        return locks.values().stream().flatMap(times -> times.values().stream()).filter(lock -> lock.isAfter(now))
                .min(Comparator.naturalOrder()).orElse(null);
    }

    private Map<Long, List<SurvivorSpentLife>> spentLives(Long leagueId) {
        return spentLifeRepository.findByIdLeagueId(leagueId).stream()
                .collect(Collectors.groupingBy(life -> life.getId().getUserId()));
    }

    private Map<Long, Instant> joinedAt(Long leagueId) {
        return membershipRepository.findByLeagueId(leagueId).stream()
                .filter(membership -> membership.getJoinedAt() != null)
                .collect(Collectors.toMap(membership -> membership.getUser().getId(), Membership::getJoinedAt));
    }
}
