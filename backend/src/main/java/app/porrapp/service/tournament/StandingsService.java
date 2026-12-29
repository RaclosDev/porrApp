package app.porrapp.service.tournament;

import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.model.Competition;
import app.porrapp.model.CompetitionTeam;
import app.porrapp.model.TournamentFormat;
import app.porrapp.model.GroupStanding;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.model.Team;
import app.porrapp.repository.GroupStandingRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.CompetitionTeamRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.stream.Collectors;

/**
 * Clasificación de la fase de grupos de un torneo: cada fila es de una competición. Los desempates
 * están en {@link GroupTiebreaker}; qué terceros pasan y con qué reglamento se ordenan lo dice el
 * {@link TournamentFormat} del torneo.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class StandingsService {

    /** Un recálculo por torneo a la vez; los de torneos distintos no se estorban. */
    private final Map<Long, java.util.concurrent.locks.ReentrantLock> recalculateLocks = new java.util.concurrent.ConcurrentHashMap<>();

    private final GroupStandingRepository standingRepository;
    private final MatchRepository matchRepository;
    private final CompetitionTeamRepository competitionTeamRepository;
    private final ScoreInvalidationService scoreInvalidationService;

    /** Clasificación de todos los grupos de un torneo, ya ordenada. */
    @org.springframework.cache.annotation.Cacheable(value = "standings", key = "#competition.id", sync = true)
    public List<GroupStanding> getStandings(Competition competition) {
        return standingsOf(competition.getId());
    }

    private List<GroupStanding> standingsOf(Long competitionId) {
        List<GroupStanding> raw = standingRepository.findByCompetitionIdOrderByGroupNameAscPositionAsc(competitionId);
        if (raw == null) {
            raw = Collections.emptyList();
        }

        List<GroupStanding> standings = raw.stream()
                .filter(gs -> gs.getGroupName() != null && !"-".equals(gs.getGroupName()) && (gs.getTeam() == null || !Team.PLACEHOLDER_NAME.equalsIgnoreCase(gs.getTeam().getName())))
                .collect(Collectors.toList());

        boolean hasPositions = !standings.isEmpty() && standings.stream().anyMatch(gs -> gs.getPosition() != null && gs.getPosition() > 0);
        if (hasPositions) {
            return standings;
        }

        Map<String, List<GroupStanding>> byGroup = standings.stream().collect(Collectors.groupingBy(gs -> gs.getGroupName().toUpperCase().trim()));
        List<Match> allMatches = matchRepository.findByCompetitionId(competitionId);
        List<GroupStanding> sorted = new ArrayList<>();
        byGroup.keySet().stream().sorted().forEach(group -> {
            List<Match> groupMatches = allMatches.stream()
                .filter(m -> group.equalsIgnoreCase(m.getGroupName()))
                .sorted(Match.BY_DATE)
                .collect(Collectors.toList());
            sorted.addAll(sortGroupStandings(byGroup.get(group), groupMatches));
        });
        return sorted;
    }

    /**
     * Ordena un grupo con los desempates de {@link GroupTiebreaker}, comunes a la FIFA y a la UEFA.
     * @param standings Equipos desordenados.
     * @param allGroupMatches Partidos del grupo, para los enfrentamientos directos entre empatados.
     * @return Clasificación ordenada.
     */
    public List<GroupStanding> sortGroupStandings(List<GroupStanding> standings, List<Match> allGroupMatches) {
        if (standings == null || standings.isEmpty()) return Collections.emptyList();
        return GroupTiebreaker.sort(standings, allGroupMatches);
    }

    /**
     * Grupos de un torneo: grupo → equipo → estadística (pts, diff, gls, mp, fp, pos, status). El tercero
     * de cada grupo lleva además {@code third}: su puesto entre los terceros según el reglamento del torneo; y quien
     * tiene partidos de grupo cancelados, cuántos ({@code cancelled}).
     */
    @org.springframework.cache.annotation.Cacheable(value = "officialPoints", key = "#competition.id", sync = true)
    public Map<String, Map<String, Map<String, Integer>>> getGroupPoints(Competition competition) {
        TournamentFormat format = TournamentFormat.of(competition);
        List<GroupStanding> standings = standingsOf(competition.getId());
        boolean hasPositions = standings.stream().anyMatch(gs -> gs.getPosition() != null && gs.getPosition() > 0);

        Map<String, Map<String, Map<String, Integer>>> result = new TreeMap<>();
        List<GroupStanding> placedThirds = new ArrayList<>();
        List<GroupStanding> unplacedThirds = new ArrayList<>();
        standings.stream()
                .filter(gs -> gs.getGroupName() != null && !"-".equals(gs.getGroupName())
                        && (gs.getTeam() == null || !Team.PLACEHOLDER_NAME.equalsIgnoreCase(gs.getTeam().getName())))
                .collect(Collectors.groupingBy(StandingsService::groupKey))
                .forEach((group, teams) -> {
                    Map<String, Map<String, Integer>> stats = result.computeIfAbsent(group, k -> new LinkedHashMap<>());
                    for (GroupStanding gs : teams) {
                        stats.put(teamKey(gs), statsOf(gs));
                        if (Integer.valueOf(3).equals(gs.getPosition())) placedThirds.add(gs);
                    }
                    if (!hasPositions && teams.size() >= 3) unplacedThirds.add(teams.get(2));
                });

        for (Match match : matchRepository.findByCompetitionIdAndStatus(competition.getId(), MatchStatusNormalized.CANCELLED)) {
            if (!"group".equalsIgnoreCase(match.getRound()) || match.getGroupName() == null) continue;
            Map<String, Map<String, Integer>> group = result.getOrDefault(match.getGroupName().toUpperCase().trim(), Map.of());
            for (Team team : Arrays.asList(match.getHomeTeam(), match.getAwayTeam())) {
                Map<String, Integer> stats = team == null ? null : group.get(teamKey(team));
                if (stats != null) stats.merge("cancelled", 1, Integer::sum);
            }
        }

        boolean eliminatesThirds = format.ranksThirds() && !hasPositions && unplacedThirds.size() >= format.bestThirds();
        if (placedThirds.isEmpty() && !eliminatesThirds) return result;

        // La FIFA ordena a los terceros solo con su clasificación; la UEFA necesita además los partidos.
        List<Match> matches = eliminatesThirds || format.tiebreak().winsRankThirds()
                ? matchRepository.findByCompetitionId(competition.getId())
                : List.of();
        placedThirds.sort(GroupTiebreaker.thirdPlaceOrder(format.tiebreak(), matches));
        for (int i = 0; i < placedThirds.size(); i++) {
            GroupStanding third = placedThirds.get(i);
            result.get(groupKey(third)).get(teamKey(third)).put("third", i + 1);
        }
        // Sin posiciones ni estados guardados, los terceros eliminados se calculan al vuelo.
        if (eliminatesThirds) {
            for (GroupStanding third : eliminatedThirds(format, unplacedThirds, matches)) {
                result.get(groupKey(third)).get(teamKey(third)).put("status", -1);
            }
        }
        return result;
    }

    private static String groupKey(GroupStanding standing) {
        return standing.getGroupName().toUpperCase().trim();
    }

    /** Nombre del equipo sin los caracteres que la web quita de sus claves ({@code teamKey}). */
    private static String teamKey(GroupStanding standing) {
        return teamKey(standing.getTeam());
    }

    private static String teamKey(Team team) {
        return team.getName().replaceAll("[.#$\\[\\]]", "");
    }

    private static Map<String, Integer> statsOf(GroupStanding gs) {
        Map<String, Integer> stats = new LinkedHashMap<>();
        stats.put("pts", orZero(gs.getPoints()));
        stats.put("diff", orZero(gs.getGoalDiff()));
        stats.put("gls", orZero(gs.getGoalsFor()));
        stats.put("mp", orZero(gs.getMatchesPlayed()));
        stats.put("fp", orZero(gs.getFairPlayPoints()));
        stats.put("pos", orZero(gs.getPosition()));
        stats.put("status", orZero(gs.getStatus()));
        return stats;
    }

    private static int orZero(Integer value) {
        return value != null ? value : 0;
    }

    /**
     * Recalcula la clasificación de los grupos de un torneo con sus partidos terminados y guarda
     * posiciones y estados matemáticos.
     */
    @org.springframework.transaction.annotation.Transactional
    public void recalculate(Competition competition) {
        recalculateWithLock(competition, () -> matchRepository.findByCompetitionId(competition.getId()));
    }

    /**
     * Igual que {@link #recalculate(Competition)}, con los partidos del torneo ya cargados: la
     * sincronización los lee una vez y los comparte con el cuadro de eliminatorias.
     */
    @org.springframework.transaction.annotation.Transactional
    public void recalculate(Competition competition, List<Match> matches) {
        recalculateWithLock(competition, () -> matches);
    }

    /** Si la clasificación de grupos del torneo ya está guardada. */
    public boolean hasStandings(Competition competition) {
        return standingRepository.existsByCompetitionId(competition.getId());
    }

    private void recalculateWithLock(Competition competition, java.util.function.Supplier<List<Match>> matches) {
        java.util.concurrent.locks.ReentrantLock lock = recalculateLocks.computeIfAbsent(
                competition.getId(), id -> new java.util.concurrent.locks.ReentrantLock());
        if (!lock.tryLock()) {
            log.info("Recálculo de la clasificación de {} omitido: ya hay otra ejecución en curso.", competition.getName());
            return;
        }
        try {
            doRecalculateStandings(competition, matches.get());
            scoreInvalidationService.evictStandingsAfterCommit();
        } finally {
            lock.unlock();
        }
    }

    private void doRecalculateStandings(Competition competition, List<Match> allMatches) {
        TournamentFormat format = TournamentFormat.of(competition);
        // Actualización in-place sin borrar la tabla para evitar StaleObjectStateException concurrente
        Map<Long, GroupStanding> existingByTeam = standingRepository
                .findByCompetitionIdOrderByGroupNameAscPositionAsc(competition.getId()).stream()
                .filter(gs -> gs.getTeam() != null && gs.getTeam().getId() != null)
                .collect(Collectors.toMap(gs -> gs.getTeam().getId(), gs -> gs, (a, b) -> a));
        Map<Long, List<Object>> previousStandings = new HashMap<>();
        existingByTeam.forEach((teamId, gs) -> previousStandings.put(teamId, scoringFields(gs)));

        Map<Long, TeamTotals> totals = totalsOf(allMatches);
        Map<String, List<GroupStanding>> standingsByGroup = new TreeMap<>();
        groupTeams(competition, format, allMatches).forEach((team, groupName) -> {
            GroupStanding standing = existingByTeam.get(team.getId());
            if (standing == null) standing = GroupStanding.builder().competition(competition).team(team).build();
            standing.setGroupName(groupName);
            totals.getOrDefault(team.getId(), new TeamTotals()).copyTo(standing);
            standingsByGroup.computeIfAbsent(groupName, k -> new ArrayList<>()).add(standing);
        });

        List<GroupStanding> sorted = new ArrayList<>();
        List<GroupStanding> thirds = new ArrayList<>();
        standingsByGroup.forEach((group, standings) -> {
            List<GroupStanding> ranked = rankGroup(group, standings, allMatches);
            if (ranked.size() >= 3) thirds.add(ranked.get(2));
            sorted.addAll(ranked);
        });
        if (format.ranksThirds()) eliminatedThirds(format, thirds, allMatches).forEach(third -> third.setStatus(-1));
        standingRepository.saveAll(sorted);

        boolean changed = sorted.stream()
                .anyMatch(gs -> !scoringFields(gs).equals(previousStandings.get(gs.getTeam().getId())));
        if (changed) {
            scoreInvalidationService.invalidateCompetition(competition.getId());
        }
    }

    /** Lo que suma un equipo en sus partidos de grupo terminados. */
    private static final class TeamTotals {
        private int points;
        private int goalDiff;
        private int goalsFor;
        private int played;
        private int fairPlay;

        private void add(int scored, int conceded, Integer fairPlayPoints) {
            points += scored > conceded ? 3 : scored == conceded ? 1 : 0;
            goalDiff += scored - conceded;
            goalsFor += scored;
            played++;
            fairPlay += orZero(fairPlayPoints);
        }

        private void copyTo(GroupStanding standing) {
            standing.setPoints(points);
            standing.setGoalDiff(goalDiff);
            standing.setGoalsFor(goalsFor);
            standing.setMatchesPlayed(played);
            standing.setFairPlayPoints(fairPlay);
            standing.setPosition(0);
            standing.setStatus(0);
        }
    }

    private static Map<Long, TeamTotals> totalsOf(List<Match> matches) {
        Map<Long, TeamTotals> totals = new HashMap<>();
        for (Match m : matches) {
            if (!"group".equalsIgnoreCase(m.getRound()) || !Boolean.TRUE.equals(m.getFinished())
                    || m.getHomeTeam() == null || m.getAwayTeam() == null
                    || m.getHomeScore() == null || m.getAwayScore() == null) continue;
            totals.computeIfAbsent(m.getHomeTeam().getId(), k -> new TeamTotals())
                    .add(m.getHomeScore(), m.getAwayScore(), m.getHomeFairPlay());
            totals.computeIfAbsent(m.getAwayTeam().getId(), k -> new TeamTotals())
                    .add(m.getAwayScore(), m.getHomeScore(), m.getAwayFairPlay());
        }
        return totals;
    }

    /** Ordena un grupo y le pone a cada equipo su puesto y su estado matemático. */
    private List<GroupStanding> rankGroup(String group, List<GroupStanding> standings, List<Match> allMatches) {
        List<Match> matches = allMatches.stream()
                .filter(m -> group.equalsIgnoreCase(m.getGroupName()))
                .sorted(Match.BY_DATE)
                .toList();
        List<GroupStanding> ranked = sortGroupStandings(standings, matches);
        Map<Long, Integer> statuses = MathematicalStatusCalculator.calculateStatus(ranked, matches);
        for (int i = 0; i < ranked.size(); i++) {
            GroupStanding standing = ranked.get(i);
            standing.setPosition(i + 1);
            standing.setStatus(statuses.getOrDefault(standing.getTeam().getId(), 0));
        }
        return ranked;
    }

    /** Terceros que ya no pueden estar entre los mejores; ninguno mientras quede algo por decidir. */
    private static List<GroupStanding> eliminatedThirds(TournamentFormat format, List<GroupStanding> thirds,
                                                        List<Match> allMatches) {
        int bestThirds = format.bestThirds();
        List<GroupStanding> ranked = thirds.stream()
                .sorted(GroupTiebreaker.thirdPlaceOrder(format.tiebreak(), allMatches))
                .toList();
        if (ranked.size() <= bestThirds) return List.of();
        List<GroupStanding> worst = ranked.subList(bestThirds, ranked.size());

        List<Match> groupMatches = allMatches.stream().filter(m -> "group".equalsIgnoreCase(m.getRound())).toList();
        boolean groupStageDone = !groupMatches.isEmpty()
                && groupMatches.stream().allMatch(m -> Boolean.TRUE.equals(m.getFinished())
                        || m.getStatus() == MatchStatusNormalized.CANCELLED);
        // Con sus partidos jugados ya no suben más; los de arriba, si acaso, sumarán.
        boolean worstPlayed = worst.stream()
                .allMatch(gs -> orZero(gs.getMatchesPlayed()) >= format.groupMatchesPerTeam());
        return groupStageDone || worstPlayed ? worst : List.of();
    }

    /**
     * Equipos de la fase de grupos, cada uno con su grupo. En un torneo con los grupos ya sorteados son
     * los de su sorteo; en el resto, los que juegan sus partidos de grupo.
     */
    private Map<Team, String> groupTeams(Competition competition, TournamentFormat format, List<Match> matches) {
        Map<Long, Team> teams = new LinkedHashMap<>();
        Map<Long, String> groups = new HashMap<>();
        if (format.seededGroups()) {
            for (CompetitionTeam drawn : competitionTeamRepository.findGroupTeams(competition.getId())) {
                Team team = drawn.getTeam();
                teams.put(team.getId(), team);
                groups.put(team.getId(), drawn.getGroupName().toUpperCase().trim());
            }
        } else {
            for (Match match : matches) {
                String group = match.getGroupName();
                if (!"group".equalsIgnoreCase(match.getRound()) || group == null || group.isBlank() || "-".equals(group.trim())) continue;
                for (Team team : Arrays.asList(match.getHomeTeam(), match.getAwayTeam())) {
                    if (Team.isPlaceholder(team) || team.getId() == null) continue;
                    teams.putIfAbsent(team.getId(), team);
                    groups.putIfAbsent(team.getId(), group.toUpperCase().trim());
                }
            }
        }
        Map<Team, String> result = new LinkedHashMap<>();
        teams.forEach((id, team) -> result.put(team, groups.get(id)));
        return result;
    }

    /** Datos de la clasificación que puntúan los cuadros: si cambia alguno, hay que recalcular las porras. */
    private static List<Object> scoringFields(GroupStanding gs) {
        return Arrays.asList(gs.getGroupName(), gs.getPoints(), gs.getGoalDiff(), gs.getGoalsFor(),
                gs.getMatchesPlayed(), gs.getFairPlayPoints(), gs.getPosition(), gs.getStatus());
    }
}
