package app.porrapp.service.prediction;

import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Match;
import app.porrapp.model.Prediction;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.scoring.ScoringRuleSet;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class CustomBracketScoringService {
    private final MatchRepository matches;
    private final TeamRepository teams;
    private final CompetitionTeamRepository competitionTeams;

    public ParticipantScoreDTO score(Prediction prediction) {
        ParticipantScoreDTO score = ParticipantScoreDTO.builder()
                .r1(0).r32(0).r16(0).qf(0).sf(0).finals(0).scorer(0).matchPoints(0).total(0)
                .log(new java.util.ArrayList<>()).exactMatches(new java.util.HashMap<>())
                .passedTeams(new java.util.HashMap<>()).build();
        PredictionDataDTO data = prediction.getBracketData();
        if (data == null || data.getCustomRounds() == null) return score;
        if (DrawnKnockout.applies(prediction.getEdition())) return scoreDrawn(prediction, data, score);
        Long competitionId = prediction.getEdition().getCompetition().getId();
        List<Match> all = matches.findByCompetitionId(competitionId);
        ScoringRuleSet rules = ScoringRuleSet.effectiveForEdition(prediction.getEdition());
        List<List<Match>> byRound = PredictableBracket.rounds(prediction.getEdition().getCompetition(), all);
        int knockoutPoints = 0;
        for (int index = 0; index < data.getCustomRounds().size(); index++) {
            Set<String> winners = (index < byRound.size() ? byRound.get(index) : List.<Match>of()).stream()
                    .filter(match -> Boolean.TRUE.equals(match.getFinished()) && match.getWinnerTeam() != null)
                    .map(match -> match.getWinnerTeam().getName())
                    .collect(Collectors.toSet());
            List<String> picks = data.getCustomRounds().get(index);
            if (picks == null) continue;
            for (String pick : picks) {
                if (winners.contains(pick)) {
                    int distanceFromFinal = data.getCustomRounds().size() - 1 - index;
                    int points = switch (distanceFromFinal) {
                        case 0 -> rules.getChampionPoints();
                        case 1 -> rules.getSemiFinalPoints();
                        case 2 -> rules.getQuarterFinalPoints();
                        case 3 -> rules.getRoundOf16Points();
                        default -> rules.getRoundOf32Points();
                    };
                    knockoutPoints += points;
                    score.getLog().add(ParticipantScoreDTO.LogEntry.builder()
                            .stage("cuadro").amount(points)
                            .msg("Ganador acertado: " + pick).build());
                }
            }
        }
        knockoutPoints += scoreRunnerUp(data.getCustomRounds(), byRound, rules, score);
        score.setR32(knockoutPoints);
        int groupPoints = scoreGroups(data, all, byRound.isEmpty() ? List.of() : byRound.get(0), competitionId, rules,
                score);
        score.setR1(groupPoints);
        score.setTotal(knockoutPoints + groupPoints);
        return score;
    }

    /**
     * Subcampeón: el finalista que la porra hace perder la final, si es el que la pierde de verdad. No se elige
     * aparte, igual que en los torneos con fase de grupos.
     */
    private static int scoreRunnerUp(List<List<String>> picks, List<List<Match>> byRound, ScoringRuleSet rules,
                                     ParticipantScoreDTO score) {
        int last = picks.size() - 1;
        if (last < 0 || last >= byRound.size() || byRound.get(last).size() != 1) return 0;
        Match played = byRound.get(last).get(0);
        if (!Boolean.TRUE.equals(played.getFinished()) || played.getWinnerTeam() == null
                || played.getHomeTeam() == null || played.getAwayTeam() == null) return 0;
        String winner = played.getWinnerTeam().getName();
        String runnerUp = winner.equals(played.getHomeTeam().getName()) ? played.getAwayTeam().getName()
                : played.getHomeTeam().getName();
        // Con una sola ronda, los finalistas son los del propio partido.
        List<String> finalists = last > 0 ? picks.get(last - 1)
                : List.of(played.getHomeTeam().getName(), played.getAwayTeam().getName());
        List<String> champion = picks.get(last);
        if (finalists == null || champion == null || champion.isEmpty() || champion.get(0) == null
                || !finalists.contains(champion.get(0))) return 0;
        if (runnerUp.equals(champion.get(0)) || !finalists.contains(runnerUp)) return 0;
        score.getLog().add(ParticipantScoreDTO.LogEntry.builder().stage("cuadro").amount(rules.getRunnerUpPoints())
                .msg("Subcampeón acertado: " + runnerUp).build());
        return rules.getRunnerUpPoints();
    }

    /** Eliminatorias sorteadas ronda a ronda: suma cada cruce en el que pasa el equipo elegido. */
    private ParticipantScoreDTO scoreDrawn(Prediction prediction, PredictionDataDTO data, ParticipantScoreDTO score) {
        List<DrawnKnockout.Round> rounds = DrawnKnockout.rounds(prediction.getEdition(),
                matches.findByCompetitionId(prediction.getEdition().getCompetition().getId()));
        ScoringRuleSet rules = ScoringRuleSet.effectiveForEdition(prediction.getEdition());
        int total = 0;
        for (int index = 0; index < Math.min(rounds.size(), data.getCustomRounds().size()); index++) {
            DrawnKnockout.Round round = rounds.get(index);
            List<String> picks = data.getCustomRounds().get(index);
            if (picks == null) continue;
            for (int tie = 0; tie < Math.min(picks.size(), round.ties().size()); tie++) {
                Team winner = round.ties().get(tie).winner();
                String pick = picks.get(tie);
                if (pick == null || winner == null || !pick.equals(winner.getName())) continue;
                if (round.series()) {
                    total += scoreSeries(round, tie, pick, seriesGames(data, index, tie), rules, score);
                    continue;
                }
                int points = DrawnKnockout.points(round.key(), rules);
                total += points;
                score.getLog().add(ParticipantScoreDTO.LogEntry.builder().stage("cuadro").amount(points)
                        .msg("final".equals(round.key()) ? "Campeón acertado: " + pick
                                : DrawnKnockout.title(round.key()) + ": acertado que pasa " + pick)
                        .build());
            }
        }
        score.setR32(total);
        score.setTotal(total);
        return score;
    }

    /**
     * Serie de la NBA acertada: los puntos de la ronda y, si además se acertó en cuántos partidos, el extra.
     *
     * @return puntos sumados
     */
    private static int scoreSeries(DrawnKnockout.Round round, int tie, String pick, Integer games,
                                   ScoringRuleSet rules, ParticipantScoreDTO score) {
        String title = DrawnKnockout.seriesTitle(round.key());
        int points = DrawnKnockout.seriesPoints(round.key(), rules);
        score.getLog().add(ParticipantScoreDTO.LogEntry.builder().stage("cuadro").amount(points)
                .msg("final".equals(round.key()) ? "Campeón acertado: " + pick
                        : title + ": acertado que gana " + pick)
                .build());
        int played = round.ties().get(tie).gamesPlayed();
        int needed = round.bestOf() / 2 + 1;
        int exact = DrawnKnockout.seriesExactPoints(round.key(), rules);
        if (round.bestOf() > 1 && games != null && games == played && exact > 0) {
            score.getLog().add(ParticipantScoreDTO.LogEntry.builder().stage("cuadro").amount(exact)
                    .msg(title + ": serie exacta, " + pick + " gana " + needed + "-" + (played - needed))
                    .build());
            return points + exact;
        }
        return points;
    }

    private static Integer seriesGames(PredictionDataDTO data, int round, int tie) {
        List<List<Integer>> games = data.getCustomSeriesGames();
        if (games == null || round >= games.size() || games.get(round) == null) return null;
        List<Integer> row = games.get(round);
        return tie < row.size() ? row.get(tie) : null;
    }

    /**
     * Grupos ya terminados: la posición exacta de cada equipo y, aparte, los que pasan. Pasan los que están en la
     * primera ronda del cuadro ({@code firstRound}); la porra hace pasar a tantos de cada grupo como pasan de verdad.
     */
    private int scoreGroups(PredictionDataDTO data, List<Match> all, List<Match> firstRound, Long competitionId,
                            ScoringRuleSet rules, ParticipantScoreDTO score) {
        if (data.getGroups() == null || data.getGroups().isEmpty()) return 0;
        Map<Long, String> groupOf = competitionTeams.groupByTeamId(competitionId);
        Map<String, List<Team>> byGroup = teams.findByCompetitionIdOrderByNameAsc(competitionId).stream()
                .filter(team -> groupOf.get(team.getId()) != null)
                .collect(Collectors.groupingBy(team -> groupOf.get(team.getId())));
        Set<String> qualified = firstRound.stream()
                .flatMap(match -> java.util.stream.Stream.of(match.getHomeTeam(), match.getAwayTeam()))
                .filter(java.util.Objects::nonNull).map(Team::getName).collect(Collectors.toSet());
        int points = 0;
        for (var group : byGroup.entrySet()) {
            List<Match> fixtures = all.stream().filter(match -> "group".equals(match.getRound())
                    && group.getKey().equals(match.getGroupName())).toList();
            if (fixtures.isEmpty() || fixtures.stream().anyMatch(match -> !Boolean.TRUE.equals(match.getFinished()))) {
                continue;
            }
            Map<String, int[]> table = new java.util.HashMap<>();
            group.getValue().forEach(team -> table.put(team.getName(), new int[3]));
            for (Match match : fixtures) {
                if (match.getHomeTeam() == null || match.getAwayTeam() == null
                        || match.getHomeScore() == null || match.getAwayScore() == null) continue;
                int[] home = table.get(match.getHomeTeam().getName());
                int[] away = table.get(match.getAwayTeam().getName());
                if (home == null || away == null) continue;
                home[0] += match.getHomeScore() > match.getAwayScore() ? 3
                        : match.getHomeScore().equals(match.getAwayScore()) ? 1 : 0;
                away[0] += match.getAwayScore() > match.getHomeScore() ? 3
                        : match.getHomeScore().equals(match.getAwayScore()) ? 1 : 0;
                home[1] += match.getHomeScore() - match.getAwayScore();
                away[1] += match.getAwayScore() - match.getHomeScore();
                home[2] += match.getHomeScore();
                away[2] += match.getAwayScore();
            }
            List<String> actual = table.keySet().stream().sorted((left, right) -> {
                for (int field = 0; field < 3; field++) {
                    int comparison = Integer.compare(table.get(right)[field], table.get(left)[field]);
                    if (comparison != 0) return comparison;
                }
                return left.compareTo(right);
            }).toList();
            List<String> predicted = data.getGroups().get(group.getKey());
            if (predicted == null) continue;
            long places = actual.stream().filter(qualified::contains).count();
            for (String team : predicted.stream().limit(places).filter(qualified::contains).toList()) {
                points += rules.getGroupQualifierPoints();
                score.getLog().add(ParticipantScoreDTO.LogEntry.builder().stage("grupos")
                        .amount(rules.getGroupQualifierPoints())
                        .msg("Pasa del grupo " + group.getKey() + ": " + team).build());
            }
            for (int index = 0; index < Math.min(actual.size(), predicted.size()); index++) {
                String team = actual.get(index);
                int[] row = table.get(team);
                boolean tied = (index > 0 && java.util.Arrays.equals(row, table.get(actual.get(index - 1))))
                        || (index + 1 < actual.size() && java.util.Arrays.equals(row, table.get(actual.get(index + 1))));
                if (!tied && team.equals(predicted.get(index))) {
                    points += rules.getGroupExactPositionPoints();
                    score.getLog().add(ParticipantScoreDTO.LogEntry.builder().stage("grupos")
                            .amount(rules.getGroupExactPositionPoints())
                            .msg("Posición acertada en el grupo " + group.getKey() + ": " + team).build());
                }
            }
        }
        return points;
    }
}
