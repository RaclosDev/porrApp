package app.porrapp.service.notification;

import app.porrapp.util.AppTime;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;

/**
 * Horario de descanso de los avisos: de 0:00 a 9:00 en España no suena nada que pueda ir antes o esperar.
 * <ul>
 *   <li>Un recordatorio que caería ahí (la UFC, la NBA) sale la noche anterior, desde las {@link #EVENING}: por la
 *       mañana ya sería tarde. El registro de avisos enviados evita que se repita.</li>
 *   <li>Un aviso de resultados espera a las {@link #WAKE_UP}.</li>
 *   <li>Los de póker y juegos de mesa no cuentan: son de una partida en curso y quien los recibe está despierto.</li>
 * </ul>
 */
public final class QuietHours {

    static final LocalTime WAKE_UP = LocalTime.of(9, 0);
    static final LocalTime EVENING = LocalTime.of(21, 0);
    /**
     * Lo último que se manda antes de medianoche. Las pasadas van cada cinco minutos: un recordatorio de las 23:58
     * se quedaría sin ninguna antes de que empiece el descanso, así que sale unos minutos antes.
     */
    static final LocalTime LAST_CALL = LocalTime.of(23, 45);

    private static final DateTimeFormatter HOUR = DateTimeFormatter.ofPattern("HH:mm").withZone(AppTime.ZONE);

    private QuietHours() {
    }

    public static boolean isQuiet(Instant now) {
        return now.atZone(AppTime.ZONE).toLocalTime().isBefore(WAKE_UP);
    }

    /** Cuándo toca el recordatorio de algo que cierra en {@code lockAt}, que normalmente sale {@code lead} antes. */
    static Instant remindAt(Instant lockAt, Duration lead) {
        Instant natural = lockAt.minus(lead);
        ZonedDateTime local = natural.atZone(AppTime.ZONE);
        if (local.toLocalTime().isBefore(WAKE_UP)) return at(local.toLocalDate().minusDays(1), EVENING);
        return local.toLocalTime().isAfter(LAST_CALL) ? at(local.toLocalDate(), LAST_CALL) : natural;
    }

    /** Si ahora se puede mandar el recordatorio de algo que cierra en {@code lockAt}: ya toca y no es hora de descanso. */
    static boolean isReminderDue(Instant lockAt, Duration lead, Instant now) {
        return !isQuiet(now) && !now.isBefore(remindAt(lockAt, lead));
    }

    /**
     * Hasta qué cierre hay que mirar para no dejarse ningún recordatorio que ya toque: por la noche, los de toda la
     * madrugada. Lo que entra aquí se filtra después con {@link #isReminderDue}.
     */
    static Instant horizon(Instant now, Duration lead) {
        ZonedDateTime local = now.atZone(AppTime.ZONE);
        return local.toLocalTime().isBefore(EVENING) ? now.plus(lead)
                : at(local.toLocalDate().plusDays(1), WAKE_UP).plus(lead);
    }

    /** Las próximas nueve de la mañana, para lo que llega durante el descanso. */
    static Instant nextWakeUp(Instant now) {
        ZonedDateTime local = now.atZone(AppTime.ZONE);
        LocalDate day = local.toLocalTime().isBefore(WAKE_UP) ? local.toLocalDate() : local.toLocalDate().plusDays(1);
        return at(day, WAKE_UP);
    }

    /** Si un aviso con esa etiqueta respeta el descanso también al reintentarlo. */
    static boolean appliesTo(String tag) {
        return tag != null && (tag.equals("prediction-reminder") || tag.equals("survivor-reminder")
                || tag.equals("knockout-draw") || tag.startsWith("matchday-finished-") || tag.startsWith("gp-result-"));
    }

    /** «a las 21:30»; si cierra pasada la medianoche, «esta noche a las 02:00» o «mañana a las 09:30». */
    static String closingTime(Instant lockAt, Instant now) {
        String hour = "a las " + HOUR.format(lockAt);
        if (!AppTime.day(lockAt).isAfter(AppTime.day(now))) return hour;
        return (lockAt.atZone(AppTime.ZONE).getHour() < 6 ? "esta noche " : "mañana ") + hour;
    }

    private static Instant at(LocalDate day, LocalTime time) {
        return day.atTime(time).atZone(AppTime.ZONE).toInstant();
    }
}
