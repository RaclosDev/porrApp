package app.porrapp.service.prediction;

import app.porrapp.dto.MatchdayPointsDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchPrediction;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchPredictionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.MembershipRepository;
import app.porrapp.repository.PredictionRepository;
import app.porrapp.util.LateMatches;
import app.porrapp.util.MatchRound;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/** Los puntos de una liga repartidos por jornadas. */
@Service
@RequiredArgsConstructor
public class MatchdayBreakdownService {

    private final EditionRepository editionRepository;
    private final PredictionRepository predictionRepository;
    private final MatchRepository matchRepository;
    private final MatchPredictionRepository matchPredictionRepository;
    private final MembershipRepository membershipRepository;
    private final MatchSelectionService matchSelectionService;

    /**
     * Desglose de puntos por jornada de todos los participantes de una liga. Solo incluye puntos positivos; la
     * web muestra 0 cuando no hay aciertos. Vacío sin liga o sin edición activa: nunca se cargan las tablas enteras.
     *
     * @return jornadas ordenadas cronológicamente con sus puntos por pronóstico
     */
    @Transactional(readOnly = true)
    public List<MatchdayPointsDTO> getMatchdayBreakdown(Long groupId) {
        Edition edition = groupId != null
                ? editionRepository.findByLeagueIdAndStatus(groupId, "ACTIVE").orElse(null)
                : null;
        if (edition == null || edition.getCompetition() == null) {
            return List.of();
        }

        Set<Long> participants = predictionRepository.findByEditionLeagueIdWithUserAndEdition(groupId).stream()
                .map(Prediction::getId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<String, Matchday> matchdays = calendarOf(edition);
        List<MatchPrediction> picks = matchPredictionRepository.findByPredictionEditionLeagueId(groupId);
        Map<Long, Instant> eliminatedAt = edition.getPoolFormat() == PoolFormat.SURVIVOR
                ? survivorEliminations(edition, picks) : Map.of();
        for (MatchPrediction pick : picks) {
            if (!scores(pick, participants, eliminatedAt)) continue;
            String label = MatchRound.label(edition, pick.getMatch());
            if (!isUsable(label)) continue;
            matchdays.computeIfAbsent(label, key -> new Matchday(label, pick.getMatch().getMatchDate()))
                    .addPoints(pick.getPrediction().getId(), pick.getPointsAwarded());
        }

        List<Matchday> ordered = new ArrayList<>(matchdays.values());
        MatchRound.sortNumberedMatchdays(ordered, matchday -> matchday.label);
        int current = currentIndex(ordered);
        return IntStream.range(0, ordered.size())
                .mapToObj(index -> ordered.get(index).toDto(index == current))
                .toList();
    }

    /**
     * Las jornadas con sus partidos. Las de una liga que elige sus partidos son solo las que tienen alguno de
     * los suyos; en una que junta varias competiciones, sus semanas.
     */
    private Map<String, Matchday> calendarOf(Edition edition) {
        Map<String, Matchday> matchdays = new LinkedHashMap<>();
        MatchSelectionService.leagueCalendar(matchSelectionService, edition, matchRepository::findByCompetitionId).stream()
                .filter(match -> match != null && match.getMatchDate() != null)
                .sorted(Comparator.comparing(Match::getMatchDate))
                .forEach(match -> {
                    String label = MatchRound.label(edition, match);
                    if (isUsable(label)) {
                        matchdays.computeIfAbsent(label, key -> new Matchday(label, match.getMatchDate())).add(match);
                    }
                });
        return matchdays;
    }

    /** Pronóstico con puntos de alguien de la liga; en superviviente, hecho antes de caer. */
    private static boolean scores(MatchPrediction pick, Set<Long> participants, Map<Long, Instant> eliminatedAt) {
        if (pick == null || pick.getPointsAwarded() == null || pick.getPointsAwarded() <= 0
                || pick.getPrediction() == null || pick.getMatch() == null) {
            return false;
        }
        Long id = pick.getPrediction().getId();
        return id != null && participants.contains(id) && !afterElimination(pick.getMatch(), eliminatedAt.get(id));
    }

    /** Elección hecha de antemano para un partido posterior al que eliminó a su porra: ya no suma. */
    private static boolean afterElimination(Match match, Instant eliminatedAt) {
        return eliminatedAt != null && match.getMatchDate() != null && match.getMatchDate().isAfter(eliminatedAt);
    }

    /** Cuándo cayó cada porra superviviente eliminada (su partido o la jornada que no eligió). */
    private Map<Long, Instant> survivorEliminations(Edition edition, List<MatchPrediction> picks) {
        Map<Long, Instant> eliminatedAt = new HashMap<>();
        SurvivorStandings survivors = new SurvivorStandings(matchRepository, membershipRepository);
        picks.stream()
                .filter(pick -> pick != null && pick.getPrediction() != null && pick.getPrediction().getId() != null)
                .collect(Collectors.groupingBy(MatchPrediction::getPrediction))
                .forEach((prediction, own) -> {
                    SurvivorRules.Standing standing = survivors.of(edition,
                            prediction.getUser() != null ? prediction.getUser().getId() : null,
                            prediction.getCreatedAt(), own);
                    if (standing.eliminated() && standing.eliminatedAt() != null) {
                        eliminatedAt.put(prediction.getId(), standing.eliminatedAt());
                    }
                });
        return eliminatedAt;
    }

    /**
     * La actual es la primera con algo por jugar en su fecha: un aplazado con fecha nueva no retiene su
     * jornada. Si solo quedan aplazados, la de uno de ellos; si ya se jugó todo, la última.
     */
    private static int currentIndex(List<Matchday> ordered) {
        int onTime = firstIndex(ordered, matchday -> LateMatches.hasOnTimeMatchToPlay(matchday.matches));
        if (onTime >= 0) return onTime;
        int unfinished = firstIndex(ordered, matchday -> !matchday.finished);
        return unfinished >= 0 ? unfinished : ordered.size() - 1;
    }

    private static int firstIndex(List<Matchday> ordered, Predicate<Matchday> condition) {
        return IntStream.range(0, ordered.size()).filter(index -> condition.test(ordered.get(index))).findFirst().orElse(-1);
    }

    private static boolean isUsable(String label) {
        return label != null && !label.isBlank() && !"Sin jornada".equalsIgnoreCase(label);
    }

    private static final class Matchday {
        private final String label;
        private final Map<Long, Integer> points = new HashMap<>();
        private final List<Match> matches = new ArrayList<>();
        private Instant date;
        private boolean finished = true;

        private Matchday(String label, Instant date) {
            this.label = label;
            this.date = date;
        }

        private void add(Match match) {
            matches.add(match);
            if (match.getMatchDate() != null && (date == null || match.getMatchDate().isBefore(date))) {
                date = match.getMatchDate();
            }
            if (LateMatches.isStillToPlay(match)) finished = false;
        }

        private void addPoints(Long predictionId, int pointsAwarded) {
            points.merge(predictionId, pointsAwarded, Integer::sum);
        }

        private MatchdayPointsDTO toDto(boolean current) {
            return MatchdayPointsDTO.builder()
                    .label(label)
                    .date(date)
                    .finished(finished)
                    .current(current)
                    .matchCount(matches.size())
                    .pointsByPrediction(points)
                    .build();
        }
    }
}
