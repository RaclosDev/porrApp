package app.porrapp.util;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

/**
 * Las fechas se guardan como instantes ({@code timestamptz}). La hora peninsular solo interviene
 * en los bordes: lo que ve quien no ha dicho su zona, lo que escribe un administrador sin desfase, los días de una jornada y la salida
 * de la API, que lleva el desfase de Madrid ({@code 2026-06-11T21:00:00+02:00}).
 */
public final class AppTime {

    public static final ZoneId ZONE = ZoneId.of("Europe/Madrid");

    private AppTime() {
    }

    /** Zona que manda el dispositivo o que hay guardada; la peninsular si falta o no se conoce. */
    public static ZoneId zone(String id) {
        return isZone(id) ? ZoneId.of(id) : ZONE;
    }

    /** Una región («America/Mexico_City»), que es lo que da un navegador; un desfase suelto no dice los cambios de hora. */
    public static boolean isZone(String id) {
        return id != null && ZoneId.getAvailableZoneIds().contains(id);
    }

    private static final DateTimeFormatter HOUR = DateTimeFormatter.ofPattern("HH:mm");

    /** Más atrás no hay nada que comparar: lo que llegue de antes es un reloj mal puesto. */
    private static final java.time.Duration OLDEST_CHOICE = java.time.Duration.ofDays(60);

    /** Cuándo se eligió algo según el dispositivo: nunca en el futuro, y ahora si no lo dice o es imposible. */
    public static Instant chosenAt(Long millis, Instant now) {
        if (millis == null || millis > now.toEpochMilli()
                || millis < now.minus(OLDEST_CHOICE).toEpochMilli()) return now;
        return Instant.ofEpochMilli(millis);
    }

    /** Hora peninsular sin desfase (la de un formulario) a instante. */
    public static Instant fromLocal(LocalDateTime local) {
        return local == null ? null : local.atZone(ZONE).toInstant();
    }

    /** Hora del instante en esa zona, como se escribe en un aviso: «21:00». */
    public static String hour(Instant instant, ZoneId zone) {
        return HOUR.format(instant.atZone(zone));
    }

    /** Día del instante en esa zona. */
    public static LocalDate day(Instant instant, ZoneId zone) {
        return instant == null ? null : LocalDate.ofInstant(instant, zone);
    }

    /** Día peninsular del instante. */
    public static LocalDate day(Instant instant) {
        return instant == null ? null : LocalDate.ofInstant(instant, ZONE);
    }

    /** Primer instante del día peninsular. */
    public static Instant startOfDay(LocalDate day) {
        return day.atStartOfDay(ZONE).toInstant();
    }

    /** Formato de la API: ISO con el desfase de Madrid. */
    public static String format(Instant instant) {
        return instant == null ? null : instant.atZone(ZONE).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
    }
}
