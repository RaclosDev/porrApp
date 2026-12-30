package app.porrapp.service.sync;

import app.porrapp.model.Match;
import app.porrapp.model.Team;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Nombres de las rondas y jornadas con las que se guardan los partidos. */
public final class EventRounds {

    private EventRounds() {
    }

    /** Final del año entre los campeones de sus torneos (Costa Rica, Venezuela), aparte de la de cada torneo. */
    static final String GRAND_FINAL = "grandfinal";

    /** Rondas eliminatorias, que una competición de liga (Champions…) también guarda. */
    private static final Set<String> KNOCKOUT_ROUNDS =
            Set.of("playoff", "r32", "r16", "qf", "sf", "third", "final", GRAND_FINAL);

    /** Fases en grupos que en América sustituyen a las semifinales: cuatro o tres equipos, todos contra todos. */
    public static final String QUADRANGULAR = "Cuadrangulares";
    public static final String TRIANGULAR = "Triangulares";

    /** Fase de una eliminatoria de liga en la que juega cada partido: ni jornada de la fase regular ni cruce. */
    public static boolean isGroupPhase(String round) {
        return round != null && (round.startsWith(QUADRANGULAR) || round.startsWith(TRIANGULAR));
    }

    /**
     * Fase de un torneo corto: «torneo-clausura-2022-23» (la regular, sin nada detrás), «clausura---playoff-finals»,
     * «apertura-playoffs--quarterfinals», «intermedio-final», «apertura-quadrangular».
     */
    private static final Pattern TOURNAMENT_PHASE = Pattern.compile("(?:torneo-)?(?:apertura|clausura|intermedio|inicial)"
            + "(?:-\\d{4}(?:-\\d{2})?)?(?:-playoffs)?(?:-+(.+))?");
    /** Eliminatorias del año sin nombre de torneo: «playoffs---finals», «championship-playoff-semifinal», «grand-final». */
    private static final Pattern YEAR_PHASE = Pattern.compile(
            "(?:championship-)?playoffs?-+((?:quarter|semi)?finals?|first-round)(?:-+.+)?|(finals|grand-finals?)");

    public static boolean isKnockout(String round) {
        return round != null && KNOCKOUT_ROUNDS.contains(round);
    }

    /** Ronda que ESPN indica en {@code season.slug}; null si el evento no la trae o no se reconoce. */
    static String fromSlug(String slug) {
        String key = slug == null ? "" : slug.toLowerCase();
        Matcher tournament = TOURNAMENT_PHASE.matcher(key);
        if (tournament.matches()) return tournament.group(1) == null ? null : leagueStage(tournament.group(1));
        Matcher year = YEAR_PHASE.matcher(key);
        if (year.matches()) return leagueStage(year.group(1) != null ? year.group(1) : year.group(2));
        // Playoffs con prefijo de la fase: «eastern-conference-playoffs---round-one» (MLS).
        int phase = key.indexOf("---");
        if (phase >= 0) return phasedRound(key.substring(0, phase), key.substring(phase + 3));
        return switch (key) {
            case "play-in" -> "playin";
            case "group-stage" -> "group";
            // Fase de grupos de las ATP Finals: sin grupos con nombre, se agrupa como una ronda.
            case "round-robin" -> "roundrobin";
            // Rondas previas de la Copa del Rey: no son fase de grupos ni entran en el cuadro.
            case "qualifying-round", "preliminary-round" -> "qualifying";
            // Fases previas de la Libertadores, antes de la fase de grupos.
            case "first-stage", "second-stage", "third-stage" -> "qualifying";
            // Final de la MLS: las de conferencia llegan con prefijo.
            case "mls-cup" -> "final";
            case "first-round", "round-one" -> "round1";
            case "second-round" -> "round2";
            case "knockout-round-playoffs" -> "playoff";
            case "round-of-32" -> "r32";
            case "round-of-16" -> "r16";
            case "quarterfinals" -> "qf";
            case "semifinals" -> "sf";
            case "3rd-place-match", "third-place-match" -> "third";
            case "final" -> "final";
            default -> null;
        };
    }

    /**
     * Eliminatoria de una liga americana. Una con nombre propio («7th-seed-game», «semifinal-qualifiers») es una
     * repesca, nunca una jornada más.
     */
    private static String leagueStage(String stage) {
        if (stage.contains("quadrangular")) return QUADRANGULAR;
        if (stage.contains("triangular")) return TRIANGULAR;
        return switch (stage.replaceFirst("^playoffs?-+", "").replaceFirst("s$", "")) {
            case "round-of-32" -> "r32";
            case "round-of-16" -> "r16";
            case "quarterfinal" -> "qf";
            case "semifinal" -> "sf";
            case "final" -> "final";
            case "grand-final" -> GRAND_FINAL;
            default -> "playoff";
        };
    }

    /**
     * Ronda de unos playoffs divididos en fases. Los de conferencia de la MLS terminan en una final de
     * conferencia que es la semifinal del torneo (la final es la MLS Cup): wild card, primera ronda (8 series),
     * semifinales de conferencia (cuartos), final de conferencia (semis).
     */
    private static String phasedRound(String prefix, String stage) {
        boolean conference = prefix.contains("conference");
        return switch (stage) {
            case "wild-card", "play-in" -> "playoff";
            case "round-one" -> "r16";
            case "quarterfinals" -> "qf";
            case "semifinals" -> conference ? "qf" : "sf";
            case "final", "finals" -> conference ? "sf" : "final";
            default -> null;
        };
    }

    public static final String MATCHDAY_PREFIX = "Jornada ";
    /** Separación máxima entre partidos de una misma jornada. */
    private static final long SAME_MATCHDAY_DAYS = 4;
    /** Más allá de este parón se da por empezada otra temporada y no se sigue numerando. */
    private static final long NEW_SEASON_GAP_DAYS = 60;

    /**
     * Jornada de un partido de liga nuevo, siguiendo la numeración "Jornada N" de los que ya la tienen:
     * va a la última jornada si aún le faltan partidos y está a pocos días; si no, a la siguiente.
     * Null si la competición no numera jornadas o el partido no encaja (aplazado antiguo, temporada nueva).
     */
    static String nextMatchday(Instant date, List<Match> numbered) {
        int latest = 0;
        for (Match m : numbered) latest = Math.max(latest, matchdayNumber(m.getRound()));
        if (latest == 0) return null;

        Set<Long> teams = new HashSet<>();
        Instant latestStart = null;
        Instant latestEnd = null;
        int latestCount = 0;
        for (Match m : numbered) {
            if (m.getHomeTeam() != null && !Team.isPlaceholder(m.getHomeTeam())) teams.add(m.getHomeTeam().getId());
            if (m.getAwayTeam() != null && !Team.isPlaceholder(m.getAwayTeam())) teams.add(m.getAwayTeam().getId());
            if (matchdayNumber(m.getRound()) != latest) continue;
            latestCount++;
            Instant d = m.getMatchDate();
            if (d == null) continue;
            if (latestStart == null || d.isBefore(latestStart)) latestStart = d;
            if (latestEnd == null || d.isAfter(latestEnd)) latestEnd = d;
        }
        if (latestEnd == null || date.isBefore(latestStart) || date.isAfter(latestEnd.plus(NEW_SEASON_GAP_DAYS, ChronoUnit.DAYS))) {
            return null;
        }
        int matchesPerMatchday = Math.max(1, teams.size() / 2);
        boolean fitsLatest = latestCount < matchesPerMatchday && !date.isAfter(latestEnd.plus(SAME_MATCHDAY_DAYS, ChronoUnit.DAYS));
        return MATCHDAY_PREFIX + (fitsLatest ? latest : latest + 1);
    }

    private static int matchdayNumber(String round) {
        if (round == null || !round.startsWith(MATCHDAY_PREFIX)) return 0;
        try {
            return Integer.parseInt(round.substring(MATCHDAY_PREFIX.length()).trim());
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
