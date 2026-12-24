package app.porrapp.service.prediction;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Team;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.TeamRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Component
@RequiredArgsConstructor
public class CustomBracketPredictionValidator {
    private final TeamRepository teams;
    private final CompetitionTeamRepository competitionTeams;
    private final MatchRepository matches;

    public void validate(Edition edition, PredictionDataDTO data) {
        validate(edition, data, Set.of());
    }

    /** @param closed grupos ya cerrados que esa persona no llegó a predecir: pueden faltar */
    public void validate(Edition edition, PredictionDataDTO data, Set<String> closed) {
        Competition competition = edition.getCompetition();
        if (!PredictableBracket.applies(edition) || data == null) {
            throw invalid("Esta edición no admite ese cuadro");
        }
        if (DrawnKnockout.applies(edition)) {
            validateDrawn(edition, data);
            return;
        }
        List<Team> catalog = teams.findByCompetitionIdOrderByNameAsc(competition.getId());
        Map<String, Set<String>> byGroup = new HashMap<>();
        Map<Long, String> groupOf = competitionTeams.groupByTeamId(competition.getId());
        for (Team team : catalog) {
            String group = groupOf.get(team.getId());
            if (group != null) {
                byGroup.computeIfAbsent(group, key -> new HashSet<>()).add(team.getName());
            }
        }
        Map<String, List<String>> selections = data.getGroups() == null ? Map.of() : data.getGroups();
        boolean custom = competition.getOwnerLeague() != null;
        if (custom && edition.getPoolFormat() == PoolFormat.FULL_BRACKET) {
            if (byGroup.isEmpty() || !byGroup.keySet().containsAll(selections.keySet())
                    || byGroup.keySet().stream().anyMatch(group -> !selections.containsKey(group) && !closed.contains(group))) {
                throw invalid("Faltan grupos por completar");
            }
            for (var entry : byGroup.entrySet()) {
                if (!selections.containsKey(entry.getKey())) continue;
                List<String> ordered = selections.get(entry.getKey());
                if (ordered == null || ordered.size() != entry.getValue().size()
                        || !new HashSet<>(ordered).equals(entry.getValue())) {
                    throw invalid("La clasificación del grupo " + entry.getKey() + " no es válida");
                }
            }
        } else if (!selections.isEmpty()) {
            throw invalid("Este cuadro no tiene fase de grupos");
        }

        List<List<Match>> bracket = PredictableBracket.rounds(competition, matches.findByCompetitionId(competition.getId()));
        List<Match> firstRound = bracket.isEmpty() ? List.of() : bracket.get(0);
        if (firstRound.isEmpty() || PredictableBracket.onlyBye(firstRound)) {
            // Cuadro completo cuyos cruces salen de los grupos: los grupos se guardan solos y el cuadro, después.
            if (custom && !selections.isEmpty() && data.getCustomRounds() != null
                    && data.getCustomRounds().isEmpty() && (data.getChampion() == null || data.getChampion().isBlank())) {
                return;
            }
            throw invalid(custom ? "El administrador aún no ha configurado los cruces" : "Aún no hay cruces del cuadro");
        }
        Set<String> seen = new HashSet<>();
        List<String> entrants = new ArrayList<>();
        for (Match match : firstRound) {
            if (match.getHomeTeam() == null) throw invalid("Cruce sin equipo");
            String home = match.getHomeTeam().getName();
            if (!seen.add(home)) throw invalid("Equipo repetido en los cruces");
            entrants.add(home);
            if (match.getAwayTeam() != null) {
                String away = match.getAwayTeam().getName();
                if (!seen.add(away)) throw invalid("Equipo repetido en los cruces");
                entrants.add(away);
            }
        }
        if (entrants.size() < 2) throw invalid("El cuadro necesita al menos dos equipos");
        List<List<String>> rounds = data.getCustomRounds();
        if (rounds == null) throw invalid("Faltan las predicciones del cuadro");
        List<String> current = new ArrayList<>();
        for (Match match : firstRound) {
            current.add(match.getHomeTeam().getName());
            current.add(match.getAwayTeam() == null ? null : match.getAwayTeam().getName());
        }
        int index = 0;
        while (current.size() > 1) {
            if (index >= rounds.size()) throw invalid("Falta una ronda del cuadro");
            List<String> picks = rounds.get(index);
            int count = (current.size() + 1) / 2;
            if (picks == null || picks.size() != count) throw invalid("Ronda incompleta");
            List<String> next = new ArrayList<>();
            for (int pair = 0; pair < count; pair++) {
                String home = current.get(pair * 2);
                String away = pair * 2 + 1 < current.size() ? current.get(pair * 2 + 1) : null;
                String pick = picks.get(pair);
                if (pick == null || (!pick.equals(home) && !pick.equals(away))) {
                    throw invalid("Un ganador no pertenece a su cruce");
                }
                if (away == null && !pick.equals(home)) throw invalid("Descanso incorrecto");
                next.add(pick);
            }
            current = next;
            index++;
        }
        if (index != rounds.size() || !current.get(0).equals(data.getChampion())) {
            throw invalid("El campeón no coincide con el cuadro");
        }
    }

    /**
     * Eliminatorias sorteadas ronda a ronda: en cada ronda ya sorteada se elige quién pasa en los cruces
     * que se quiera (null deja uno sin elegir); las rondas sin sortear van vacías. El campeón es el
     * elegido en la final.
     */
    private void validateDrawn(Edition edition, PredictionDataDTO data) {
        if (data.getGroups() != null && !data.getGroups().isEmpty()) {
            throw invalid("Este cuadro no tiene fase de grupos");
        }
        List<DrawnKnockout.Round> rounds = DrawnKnockout.rounds(edition,
                matches.findByCompetitionId(edition.getCompetition().getId()));
        if (rounds.isEmpty()) throw invalid("Aún no se han sorteado los cruces");
        List<List<String>> picks = data.getCustomRounds();
        if (picks == null) throw invalid("Faltan las predicciones del cuadro");
        if (picks.size() > rounds.size()) throw invalid("El cuadro tiene más rondas que la competición");
        boolean any = false;
        String finalPick = null;
        for (int index = 0; index < picks.size(); index++) {
            List<String> row = picks.get(index);
            if (row == null || row.isEmpty()) continue;
            DrawnKnockout.Round round = rounds.get(index);
            if (!round.drawn()) {
                throw invalid("La ronda de " + DrawnKnockout.title(round.key()) + " aún no se ha sorteado");
            }
            if (row.size() != round.ties().size()) {
                throw invalid("Los cruces de " + DrawnKnockout.title(round.key()) + " han cambiado: vuelve a cargar");
            }
            for (int tie = 0; tie < row.size(); tie++) {
                String pick = row.get(tie);
                if (pick == null) continue;
                if (!round.ties().get(tie).has(pick)) throw invalid("Un equipo elegido no juega ese cruce");
                any = true;
            }
            if ("final".equals(round.key())) finalPick = row.get(0);
        }
        if (!any) throw invalid("Elige quién pasa en algún cruce");
        String champion = data.getChampion() == null || data.getChampion().isBlank() ? null : data.getChampion();
        if (!java.util.Objects.equals(champion, finalPick)) {
            throw invalid("El campeón no coincide con el elegido en la final");
        }
        validateSeriesGames(rounds, picks, data.getCustomSeriesGames());
    }

    /**
     * En cuántos partidos se gana cada serie de la NBA: de 4 a 7, solo en series al mejor de 7 y donde se
     * ha elegido ganador. En fútbol y en el play-in no se elige.
     */
    private void validateSeriesGames(List<DrawnKnockout.Round> rounds, List<List<String>> picks,
                                     List<List<Integer>> games) {
        if (games == null) return;
        if (games.size() > picks.size()) throw invalid("Hay resultados de series sin ganador elegido");
        for (int index = 0; index < games.size(); index++) {
            List<Integer> row = games.get(index);
            if (row == null || row.stream().allMatch(java.util.Objects::isNull)) continue;
            DrawnKnockout.Round round = rounds.get(index);
            List<String> winners = picks.get(index);
            if (round.bestOf() < 2 || winners == null || row.size() != winners.size()) {
                throw invalid("En " + DrawnKnockout.seriesTitle(round.key()) + " no se elige el resultado de la serie");
            }
            int needed = round.bestOf() / 2 + 1;
            for (int tie = 0; tie < row.size(); tie++) {
                Integer count = row.get(tie);
                if (count == null) continue;
                if (winners.get(tie) == null) throw invalid("Elige primero quién gana la serie");
                if (count < needed || count > round.bestOf()) {
                    throw invalid("Una serie se gana en " + needed + " a " + round.bestOf() + " partidos");
                }
            }
        }
    }

    private BusinessException invalid(String reason) {
        return BusinessException.badRequest(reason);
    }
}
