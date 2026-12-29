package app.porrapp.scoring;

import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.stream.Collectors;

/**
 * Estrategia de puntuación de todas las ligas: aplica las reglas de cada edición
 * ({@link #withRules}) a sus predicciones de partidos, cuadros, series, Grandes Premios y peleas.
 * Sin reglas guardadas usa {@link ScoringRuleSet#defaults()}.
 */
@Component
public class DefaultScoringStrategy implements ScoringStrategy {

    private final ScoringRuleSet rules;

    public DefaultScoringStrategy() {
        this(ScoringRuleSet.defaults());
    }

    public DefaultScoringStrategy(ScoringRuleSet rules) {
        this.rules = rules != null ? rules : ScoringRuleSet.defaults();
    }

    public ScoringRuleSet getRules() {
        return rules;
    }

    @Override
    public ScoringStrategy withRules(ScoringRuleSet rules) {
        return new DefaultScoringStrategy(rules);
    }

    @Override
    public void evaluateScores(ParticipantScoreDTO score, CalculationContext ctx) {
        evaluateGroupStage(score, ctx);
        evaluateKnockouts(score, ctx);
        evaluateFinalsAndThirdPlace(score, ctx);
        evaluateTopScorer(score, ctx);
    }

    private void evaluateGroupStage(ParticipantScoreDTO score, CalculationContext ctx) {
        if (ctx.part().getGroups() == null) return;

        Set<String> awardedQualifiers = new HashSet<>();
        for (String g : ctx.part().getGroups().keySet()) {
            List<String> pTeams = ctx.part().getGroups().get(g);
            List<String> oTeams = (ctx.off() != null && ctx.off().getGroups() != null) ? ctx.off().getGroups().get(g) : null;
            List<String> vTeams = ctx.orderedTeamsPerGroup() != null ? ctx.orderedTeamsPerGroup().get(g) : null;
            boolean started = started(g, ctx.officialPoints());

            String p1 = getSafeTeam(pTeams, 0);
            String p2 = getSafeTeam(pTeams, 1);
            String p3 = getSafeTeam(pTeams, 2);

            String o1 = getSafeTeam(oTeams, 0);
            String o2 = getSafeTeam(oTeams, 1);
            String o3 = getSafeTeam(oTeams, 2);

            String v1 = getSafeTeam(vTeams, 0);
            String v2 = getSafeTeam(vTeams, 1);
            String v3 = getSafeTeam(vTeams, 2);

            // Antes del primer partido del grupo su orden es el de salida: ni clasifica ni da puestos.
            String actualO1 = !started ? null : (o1 != null && !o1.contains("º")) ? o1 : v1;
            String actualO2 = !started ? null : (o2 != null && !o2.contains("º")) ? o2 : v2;
            String actualO3 = !started ? null : (o3 != null && !o3.contains("º")) ? o3 : v3;

            boolean p1Passed = started && isPassed(p1, actualO1, actualO2, ctx.off(), ctx.bestVirtualThirds());
            boolean p2Passed = started && isPassed(p2, actualO1, actualO2, ctx.off(), ctx.bestVirtualThirds());

            boolean p3Selected = ctx.part().getThirds() != null && ctx.part().getThirds().contains(p3);
            boolean p3ActuallyPassed = started && isPassed(p3, actualO1, actualO2, ctx.off(), ctx.bestVirtualThirds());
            boolean p3Passed = p3Selected && p3ActuallyPassed;

            boolean p1Exact = actualO1 != null && actualO1.equals(p1);
            boolean p2Exact = actualO2 != null && actualO2.equals(p2);
            boolean p3Exact = actualO3 != null && actualO3.equals(p3) && p3Selected && p3ActuallyPassed;

            if (p1 != null && awardedQualifiers.add(p1)) awardGroupPoints(score, p1, g, "1º", p1Passed, p1Exact);
            if (p2 != null && awardedQualifiers.add(p2)) awardGroupPoints(score, p2, g, "2º", p2Passed, p2Exact);
            if (p3 != null && awardedQualifiers.add(p3)) awardGroupPoints(score, p3, g, "Mejor 3º", p3Passed, p3Exact);

            Map<String, Object> exact = new HashMap<>();
            exact.put("1", p1Exact);
            exact.put("2", p2Exact);
            exact.put("3", p3Exact);
            score.getExactMatches().put(g, exact);

            // Un puesto sin elegir no lleva equipo, y el JSON del desglose no admite una clave nula.
            if (p1 != null) score.getPassedTeams().put(p1, p1Passed);
            if (p2 != null) score.getPassedTeams().put(p2, p2Passed);
            if (p3 != null) score.getPassedTeams().put(p3, p3Passed);
        }
    }

    private void evaluateKnockouts(ParticipantScoreDTO score, CalculationContext ctx) {
        checkRound(score, ctx.part().getFlatR16(), ctx.offOctavos(), rules.getRoundOf32Points(), "r32", "1/16: %s a octavos");
        checkRound(score, ctx.part().getFlatQf(), ctx.offQf(), rules.getRoundOf16Points(), "r16", "Octavos: %s a cuartos");
        checkRound(score, ctx.part().getFlatSf(), ctx.offSf(), rules.getQuarterFinalPoints(), "qf", "Cuartos: %s a semis");
        checkRound(score, ctx.part().getFinalMatch(), ctx.offFinal(), rules.getSemiFinalPoints(), "sf", "Semis: %s a la final");
    }

    private void evaluateFinalsAndThirdPlace(ParticipantScoreDTO score, CalculationContext ctx) {
        if (ctx.part().getChampion() != null && ctx.part().getChampion().equals(ctx.offChampion())) {
            award(score, rules.getChampionPoints(), "finals", "Final: " + ctx.part().getChampion() + " Campeón");
        }

        String off2nd = getSecond(ctx.offFinal(), ctx.offChampion());
        String part2nd = getSecond(ctx.part().getFinalMatch(), ctx.part().getChampion());
        if (part2nd != null && part2nd.equals(off2nd)) {
            award(score, rules.getRunnerUpPoints(), "finals", "Final: " + part2nd + " Subcampeón");
        }

        if (ctx.off() != null) {
            if (ctx.part().getThirdPlaceWinner() != null && ctx.part().getThirdPlaceWinner().equals(ctx.off().getThirdPlaceWinner())) {
                award(score, rules.getThirdPlacePoints(), "finals", "3º/4º: " + ctx.part().getThirdPlaceWinner() + " Tercer puesto");
            }

            String off4th = getSecond(ctx.off().getThirdPlaceMatch(), ctx.off().getThirdPlaceWinner());
            String part4th = getSecond(ctx.part().getThirdPlaceMatch(), ctx.part().getThirdPlaceWinner());
            if (part4th != null && part4th.equals(off4th)) {
                award(score, rules.getFourthPlacePoints(), "finals", "3º/4º: " + part4th + " Cuarto puesto");
            }
        }
    }

    private void evaluateTopScorer(ParticipantScoreDTO score, CalculationContext ctx) {
        if (rules == null || rules.getTopScorerPoints() <= 0) {
            return;
        }
        if (ctx.offChampion() == null) {
            return;
        }
        ScorerChoice choice = ctx.scorerChoice() != null ? ctx.scorerChoice() : ScorerChoice.of(ctx.part());
        TopScorerAward.Award won = TopScorerAward.evaluate(choice, ctx.allScorers(),
                ctx.off() != null ? ctx.off().getScorer() : null, rules.getTopScorerPoints());
        if (won != null) {
            award(score, won.points(), "scorer", won.message());
        }
    }

    private String getSafeTeam(List<String> teams, int index) {
        return (teams != null && teams.size() > index) ? teams.get(index) : null;
    }

    private void checkRound(ParticipantScoreDTO score, List<String> pTeams, Collection<String> oTeams, int pts, String stage, String msgTemplate) {
        if (pTeams == null || oTeams == null) return;
        List<String> flatO = oTeams.stream().filter(Objects::nonNull).collect(Collectors.toList());
        for (String t : new LinkedHashSet<>(pTeams)) {
            if (t != null && flatO.contains(t)) {
                award(score, pts, stage, String.format(msgTemplate, t));
            }
        }
    }

    private String getSecond(List<String> match, String winner) {
        if (match == null || winner == null) return null;
        return match.stream().filter(t -> t != null && !t.equals(winner)).findFirst().orElse(null);
    }

    private void awardGroupPoints(ParticipantScoreDTO score, String team, String group, String posDesc, boolean passed, boolean exact) {
        if (passed && exact) {
            int total = rules.getGroupQualifierPoints() + rules.getGroupExactPositionPoints();
            award(score, total, "r1", "Grupo " + group + ": " + team + " clasificado en posición exacta (" + posDesc + ")");
        } else {
            if (passed) award(score, rules.getGroupQualifierPoints(), "r1", "Grupo " + group + ": " + team + " clasificado a la siguiente fase");
            if (exact) award(score, rules.getGroupExactPositionPoints(), "r1", "Grupo " + group + ": " + team + " acierto posición exacta (" + posDesc + ")");
        }
    }

    private void award(ParticipantScoreDTO score, int amount, String stage, String msg) {
        switch (stage) {
            case "r1": score.setR1(score.getR1() + amount); break;
            case "r32": score.setR32(score.getR32() + amount); break;
            case "r16": score.setR16(score.getR16() + amount); break;
            case "qf": score.setQf(score.getQf() + amount); break;
            case "sf": score.setSf(score.getSf() + amount); break;
            case "finals": score.setFinals(score.getFinals() + amount); break;
            case "scorer": score.setScorer(score.getScorer() + amount); break;
        }
        score.getLog().add(ParticipantScoreDTO.LogEntry.builder().stage(stage).amount(amount).msg(msg).build());
    }

    private boolean isPassed(String team, String actualO1, String actualO2, PredictionDataDTO off, List<String> bestVirtualThirds) {
        if (team == null) return false;
        if (actualO1 != null && actualO1.equals(team)) return true;
        if (actualO2 != null && actualO2.equals(team)) return true;
        if (off != null && off.getThirds() != null && off.getThirds().contains(team)) return true;
        if (bestVirtualThirds != null && bestVirtualThirds.contains(team)) return true;

        if (off != null && off.getGroups() != null) {
            for (List<String> gTeams : off.getGroups().values()) {
                if (!gTeams.isEmpty() && team.equals(gTeams.get(0))) return true;
                if (gTeams.size() > 1 && team.equals(gTeams.get(1))) return true;
            }
        }
        return false;
    }

    /** Algún equipo del grupo ha jugado ya; sin datos de partidos jugados se da por empezado. */
    private static boolean started(String group, Map<String, Map<String, Map<String, Integer>>> officialPoints) {
        Map<String, Map<String, Integer>> teams = officialPoints != null ? officialPoints.get(group) : null;
        return teams == null || teams.isEmpty()
                || teams.values().stream().anyMatch(stats -> stats.getOrDefault("mp", 1) > 0);
    }
}
