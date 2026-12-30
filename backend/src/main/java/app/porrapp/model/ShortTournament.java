package app.porrapp.model;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Torneo corto de una liga americana: el año se parte en Apertura y Clausura (y, en Uruguay, también Intermedio o
 * Inicial), cada uno con su tabla, sus jornadas desde la 1 y su campeón. Cada uno es una temporada propia, aunque el
 * proveedor los dé juntos.
 *
 * @param name «Apertura», «Clausura»…
 * @param year año en que se juega, el de su nombre: el Clausura de la temporada 2026-27 es el «Clausura 2027»
 */
public record ShortTournament(String name, int year) {

    private static final String NAMES = "apertura|clausura|intermedio|inicial";
    /** «torneo-clausura», «clausura---quarterfinals», «torneo-apertura-2026», «clausura-2026---7th-seed-game». */
    private static final Pattern SLUG = Pattern.compile("(?:torneo-)?(" + NAMES + ")(?:-.*)?");
    /** «Torneo Clausura», «2026 Torneo Clausura» o «Torneo Clausura 2026», sin sus eliminatorias. */
    private static final Pattern REGULAR_PHASE = Pattern.compile("(?i)(?:\\d{4} )?(?:torneo )?(" + NAMES + ")(?: \\d{4})?");
    private static final Pattern ANY_PHASE = Pattern.compile("(?i)(?:\\d{4} )?(?:torneo )?(" + NAMES + ")\\b.*");
    private static final Pattern LABEL = Pattern.compile("(?i)(" + NAMES + ") (\\d{4})");

    /** Nombre visible, el que se guarda como temporada de la competición. */
    public String label() {
        return name + " " + year;
    }

    /** Torneo que guarda la temporada de una competición; null si no se juega por torneos cortos. */
    public static ShortTournament ofSeason(String season) {
        Matcher label = season == null ? null : LABEL.matcher(season);
        return label != null && label.matches() ? new ShortTournament(capitalized(label.group(1)), Integer.parseInt(label.group(2))) : null;
    }

    /**
     * Torneo de un partido.
     *
     * @param slug       fase según el proveedor
     * @param seasonYear año en que empieza su temporada según el proveedor; 0 si no lo dice
     * @param date       fecha del partido
     * @return null si la fase no es de un torneo corto (una liga de temporada única, la final del año)
     */
    public static ShortTournament ofEvent(String slug, int seasonYear, Instant date) {
        Matcher phase = slug == null ? null : SLUG.matcher(slug);
        if (phase == null || !phase.matches() || date == null) return null;
        return of(phase.group(1), seasonYear, date);
    }

    /** Torneo cuya fase regular se llama así («Torneo Clausura»); null si es otra fase, como sus cuartos. */
    public static ShortTournament ofRegularPhase(String phaseName, int seasonYear, Instant date) {
        Matcher phase = phaseName == null ? null : REGULAR_PHASE.matcher(phaseName.trim());
        return phase != null && phase.matches() && date != null ? of(phase.group(1), seasonYear, date) : null;
    }

    /** Si una fase del proveedor («Clausura - Finals») es de este torneo; true si la fase no nombra ninguno. */
    public boolean couldBe(String phaseName) {
        Matcher phase = phaseName == null ? null : ANY_PHASE.matcher(phaseName.trim());
        return phase == null || !phase.matches() || phase.group(1).equalsIgnoreCase(name);
    }

    /**
     * En una temporada que cruza el año, el Apertura es del primero (también si su final cae en enero) y los demás,
     * del segundo.
     */
    private static ShortTournament of(String name, int seasonYear, Instant date) {
        int played = date.atZone(ZoneOffset.UTC).getYear();
        boolean spill = seasonYear > 0 && played == seasonYear + 1 && "apertura".equalsIgnoreCase(name);
        return new ShortTournament(capitalized(name), spill ? seasonYear : played);
    }

    private static String capitalized(String name) {
        return name.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + name.substring(1).toLowerCase(java.util.Locale.ROOT);
    }
}
