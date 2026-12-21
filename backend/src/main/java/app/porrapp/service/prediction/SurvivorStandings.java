package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.Membership;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import lombok.RequiredArgsConstructor;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Situación de cada porra superviviente con todo el calendario de su competición, para contar también las
 * jornadas sin elegir. Vale para un cálculo: carga cada calendario una sola vez.
 */
@RequiredArgsConstructor
final class SurvivorStandings {

    private final MatchRepository matchRepository;
    private final MembershipRepository membershipRepository;
    private final Map<Long, List<Match>> calendars = new HashMap<>();
    private final Instant now = Instant.now();

    /** @param fallbackStart desde cuándo cuenta si no consta cuándo entró en la liga */
    SurvivorRules.Standing of(Edition edition, Long userId, Instant fallbackStart, List<MatchPrediction> picks) {
        Long competitionId = edition.getCompetition() != null ? edition.getCompetition().getId() : null;
        List<Match> calendar = competitionId == null ? List.of()
                : calendars.computeIfAbsent(competitionId, matchRepository::findByCompetitionId);
        Instant startAt = fallbackStart;
        if (userId != null && edition.getLeague() != null && edition.getLeague().getId() != null) {
            startAt = membershipRepository.findById(new Membership.MembershipId(userId, edition.getLeague().getId()))
                    .map(Membership::getJoinedAt)
                    .orElse(fallbackStart);
        }
        return SurvivorRules.standing(picks, calendar, startAt, now, SurvivorRules.Settings.of(edition));
    }
}
