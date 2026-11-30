package app.porrapp.service.admin;

import app.porrapp.dto.AdminMisplacedMatchDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.util.LateMatches;
import app.porrapp.util.MatchRound;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Partidos fuera de su jornada en las competiciones de las ligas activas: los adelantados (dos de la
 * jornada 23 jugados antes de la 15) y los aplazados. Se calcula al vuelo desde los partidos; no se
 * guarda ni se resuelve nada: es solo para que el administrador se entere.
 */
@Service
@RequiredArgsConstructor
public class AdminMisplacedMatchService {

    static final String ADVANCED = "ADVANCED";
    static final String LATE = "LATE";
    static final String POSTPONED = "POSTPONED";

    private static final Pattern NUMBERED = Pattern.compile("^(?:jornada|semana)\\s+(\\d{1,4})$",
            Pattern.CASE_INSENSITIVE);
    private static final Comparator<Instant> NULLS_LAST = Comparator.nullsLast(Comparator.naturalOrder());

    private final EditionRepository editionRepository;
    private final CompetitionRepository competitionRepository;
    private final MatchRepository matchRepository;

    /** Por competición y, dentro de cada una, por fecha. */
    @Transactional(readOnly = true)
    public List<AdminMisplacedMatchDTO> list() {
        List<Long> competitionIds = editionRepository.findCompetitionIdsInUse();
        if (competitionIds.isEmpty()) return List.of();
        Map<Long, String> names = competitionRepository.findAllById(competitionIds).stream()
                .collect(Collectors.toMap(Competition::getId, c -> c.getName() == null ? "" : c.getName()));
        List<AdminMisplacedMatchDTO> result = new ArrayList<>();
        for (Long id : competitionIds) {
            result.addAll(find(names.getOrDefault(id, ""), matchRepository.findByCompetitionId(id)));
        }
        result.sort(Comparator.comparing(AdminMisplacedMatchDTO::competition)
                .thenComparing(AdminMisplacedMatchDTO::matchDate, NULLS_LAST));
        return result;
    }

    /** Los partidos fuera de su jornada de una competición. */
    static List<AdminMisplacedMatchDTO> find(String competition, List<Match> matches) {
        Map<String, List<Match>> byRound = new LinkedHashMap<>();
        matches.stream()
                .sorted(Comparator.comparing(Match::getMatchDate, NULLS_LAST))
                .forEach(m -> byRound.computeIfAbsent(MatchRound.label(m), label -> new ArrayList<>()).add(m));

        // Lo que se juega con su jornada: con eso se ve qué va adelantado y con qué jornada va cada uno.
        Map<String, List<Match>> onTime = new LinkedHashMap<>();
        byRound.forEach((label, round) -> onTime.put(label, round.stream()
                .filter(m -> m.getMatchDate() != null && m.getStatus() != MatchStatusNormalized.POSTPONED
                        && !LateMatches.isLate(m, round))
                .toList()));

        Map<Match, String> kinds = new LinkedHashMap<>();
        byRound.forEach((label, round) -> round.forEach(match -> {
            String kind = kindOf(match, label, round, onTime);
            if (kind != null) kinds.put(match, kind);
        }));
        // Sin los adelantados: los dos de la 23 del 2 de diciembre no estiran la 23 hasta entonces.
        Map<String, List<Match>> inPlace = new LinkedHashMap<>();
        onTime.forEach((label, round) -> inPlace.put(label, round.stream()
                .filter(m -> !kinds.containsKey(m)).toList()));

        List<AdminMisplacedMatchDTO> result = new ArrayList<>();
        kinds.forEach((match, kind) -> {
            String label = MatchRound.label(match);
            result.add(new AdminMisplacedMatchDTO(kind, competition, match.getId(),
                    name(match.getHomeTeam()) + " - " + name(match.getAwayTeam()), label, match.getMatchDate(),
                    POSTPONED.equals(kind) ? null : playedInRound(match, label, inPlace)));
        });
        return result;
    }

    private static String kindOf(Match match, String label, List<Match> round, Map<String, List<Match>> onTime) {
        if (match.getStatus() == MatchStatusNormalized.POSTPONED && !Boolean.TRUE.equals(match.getFinished())) {
            return POSTPONED;
        }
        if (LateMatches.isLate(match, round)) return LATE;
        return isAdvanced(match, label, onTime) ? ADVANCED : null;
    }

    /** Por jugar y antes que algún partido por jugar, en su fecha, de una jornada de número más bajo. */
    private static boolean isAdvanced(Match match, String label, Map<String, List<Match>> onTime) {
        Integer number = number(label);
        if (number == null || match.getMatchDate() == null || !LateMatches.isStillToPlay(match)) return false;
        return onTime.entrySet().stream().anyMatch(entry -> {
            Integer other = number(entry.getKey());
            return other != null && other < number && entry.getValue().stream()
                    .anyMatch(m -> LateMatches.isStillToPlay(m) && m.getMatchDate().isAfter(match.getMatchDate()));
        });
    }

    /**
     * La otra jornada cuyos partidos en su fecha abarcan la del partido o, si ninguna la abarca, la que
     * queda más cerca de ella.
     */
    private static String playedInRound(Match match, String ownLabel, Map<String, List<Match>> onTime) {
        Instant date = match.getMatchDate();
        if (date == null) return null;
        String best = null;
        Duration bestGap = null;
        for (Map.Entry<String, List<Match>> entry : onTime.entrySet()) {
            if (entry.getKey().equals(ownLabel) || entry.getValue().isEmpty()) continue;
            Instant first = entry.getValue().getFirst().getMatchDate();
            Instant last = entry.getValue().getLast().getMatchDate();
            Duration gap = Duration.ZERO;
            if (date.isBefore(first)) gap = Duration.between(date, first);
            else if (date.isAfter(last)) gap = Duration.between(last, date);
            if (bestGap == null || gap.compareTo(bestGap) < 0) {
                best = entry.getKey();
                bestGap = gap;
            }
        }
        return best;
    }

    private static Integer number(String label) {
        Matcher m = NUMBERED.matcher(label == null ? "" : label.trim());
        return m.matches() ? Integer.valueOf(m.group(1)) : null;
    }

    private static String name(Team team) {
        return team == null || team.getName() == null ? Team.PLACEHOLDER_NAME : team.getName();
    }
}
