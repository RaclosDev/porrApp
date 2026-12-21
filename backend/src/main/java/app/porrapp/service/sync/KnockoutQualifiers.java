package app.porrapp.service.sync;

import app.porrapp.model.Match;
import app.porrapp.model.Team;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Quién pasa las eliminatorias que el proveedor deja sin ganador. Pasa en la Liga MX: con el global empatado
 * pasa el mejor clasificado y ESPN no lo marca (a veces incluso lo anuncia mal en la nota). El equipo que
 * pasa es el que juega la ronda siguiente, así que en cuanto aparece allí se da por ganador del cruce.
 */
final class KnockoutQualifiers {
    /** Rondas en orden; el tercer puesto no cuenta, porque lo juegan los dos que caen en semifinales. */
    static final List<String> ORDER = List.of("playoff", "r32", "r16", "qf", "sf", "final");

    /** Los partidos de un cruce (ida y vuelta o una serie) caben en este margen. */
    private static final Duration SAME_TIE = Duration.ofDays(21);

    /** La ronda siguiente empieza antes de este margen; más allá ya es otra temporada u otro torneo. */
    private static final Duration NEXT_ROUND = Duration.ofDays(75);

    private static final Comparator<Match> BY_DATE = Comparator.comparing(Match::getMatchDate)
            .thenComparing(Match::getId, Comparator.nullsLast(Comparator.<Long>naturalOrder()));

    private KnockoutQualifiers() {
    }

    /**
     * Partido que decide cada cruce terminado sin ganador y el equipo que pasa, deducido de la ronda
     * siguiente. Un cruce con algún partido con ganador ya está resuelto. Si no aparece ninguno de los dos, o
     * aparecen los dos, no se deduce nada.
     */
    static Map<Match, Team> infer(List<Match> matches) {
        List<Match> knockout = matches.stream()
                .filter(m -> ORDER.contains(m.getRound()) && m.getMatchDate() != null
                        && real(m.getHomeTeam()) && real(m.getAwayTeam()))
                .sorted(BY_DATE)
                .toList();

        List<List<Match>> ties = new ArrayList<>();
        Map<String, List<Match>> latestTie = new HashMap<>();
        for (Match match : knockout) {
            String key = match.getRound() + ":" + pair(match);
            List<Match> tie = latestTie.get(key);
            if (tie == null || Duration.between(tie.get(tie.size() - 1).getMatchDate(), match.getMatchDate())
                    .compareTo(SAME_TIE) > 0) {
                tie = new ArrayList<>();
                ties.add(tie);
                latestTie.put(key, tie);
            }
            tie.add(match);
        }

        Map<Match, Team> qualifiers = new LinkedHashMap<>();
        for (List<Match> tie : ties) {
            Match decider = tie.get(tie.size() - 1);
            if (!Boolean.TRUE.equals(decider.getFinished())
                    || tie.stream().anyMatch(leg -> leg.getWinnerTeam() != null)) {
                continue;
            }
            Set<Long> nextRound = teamsInLaterRounds(knockout, decider);
            boolean home = nextRound.contains(decider.getHomeTeam().getId());
            boolean away = nextRound.contains(decider.getAwayTeam().getId());
            if (home != away) qualifiers.put(decider, home ? decider.getHomeTeam() : decider.getAwayTeam());
        }
        return qualifiers;
    }

    private static Set<Long> teamsInLaterRounds(List<Match> knockout, Match decider) {
        int round = ORDER.indexOf(decider.getRound());
        Instant from = decider.getMatchDate();
        Instant until = from.plus(NEXT_ROUND);
        return knockout.stream()
                .filter(m -> ORDER.indexOf(m.getRound()) > round)
                .filter(m -> m.getMatchDate().isAfter(from) && !m.getMatchDate().isAfter(until))
                .flatMap(m -> Stream.of(m.getHomeTeam().getId(), m.getAwayTeam().getId()))
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
    }

    /** Pareja de rivales sin importar quién es local. */
    private static String pair(Match match) {
        long home = match.getHomeTeam().getId();
        long away = match.getAwayTeam().getId();
        return Math.min(home, away) + "-" + Math.max(home, away);
    }

    private static boolean real(Team team) {
        return team != null && team.getId() != null && !Team.isPlaceholder(team);
    }
}
