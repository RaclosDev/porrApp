package app.porrapp.service.sync;

import app.porrapp.model.Match;
import app.porrapp.model.Team;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Nombres de las rondas y jornadas con las que se guardan los partidos. */
public final class EventRounds {

    private EventRounds() {
    }

    /** Rondas eliminatorias, que una competición de liga (Champions…) también guarda. */
    private static final Set<String> KNOCKOUT_ROUNDS =
            Set.of("playoff", "r32", "r16", "qf", "sf", "third", "final");

    public static boolean isKnockout(String round) {
        return round != null && KNOCKOUT_ROUNDS.contains(round);
    }

    /** Ronda que ESPN indica en {@code season.slug}; null si el evento no la trae o no se reconoce. */
    static String fromSlug(String slug) {
        String key = slug == null ? "" : slug.toLowerCase();
        // Playoffs con prefijo de la fase: «eastern-conference-playoffs---round-one» (MLS),
        // «apertura---quarterfinals» (Liga MX).
        int phase = key.indexOf("---");
        if (phase >= 0) {
            String round = phasedRound(key.substring(0, phase), key.substring(phase + 3));
            // Una repesca con nombre propio («clausura-2026---7th-seed-game») no es una jornada más.
            return round == null && key.matches("(torneo-)?(apertura|clausura|intermedio|inicial)-.*") ? "playoff" : round;
        }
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
            case "first-round" -> "round1";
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
     * Ronda de unos playoffs divididos en fases. Los de conferencia de la MLS terminan en una final de
     * conferencia que es la semifinal del torneo (la final es la MLS Cup): wild card, primera ronda (8 series),
     * semifinales de conferencia (cuartos), final de conferencia (semis). La liguilla de la Liga MX va de
     * cuartos a la final; el play-in que la precedía, como playoff.
     */
    private static String phasedRound(String prefix, String stage) {
        boolean conference = prefix.contains("conference");
        return switch (stage) {
            case "wild-card", "play-in" -> "playoff";
            case "round-of-32" -> "r32";
            case "round-one", "round-of-16" -> "r16";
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
