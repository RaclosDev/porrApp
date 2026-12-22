package app.porrapp.service.notification;

import app.porrapp.util.AppTime;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

/** De 0:00 a 9:00 no suena ningún recordatorio, y ninguno se pierde por eso. */
class QuietHoursTest {
    private static final Duration HOUR = Duration.ofHours(1);
    private static final Duration PASS = Duration.ofMinutes(5);

    private static Instant madrid(int day, int hour, int minute) {
        return AppTime.fromLocal(LocalDateTime.of(2026, 12, day, hour, minute));
    }

    @Test
    void remindersOfTheEarlyHoursGoOutTheEveningBefore() {
        assertThat(QuietHours.remindAt(madrid(23, 1, 0), HOUR)).isEqualTo(madrid(22, 21, 0));
        assertThat(QuietHours.remindAt(madrid(23, 4, 30), HOUR)).isEqualTo(madrid(22, 21, 0));
        assertThat(QuietHours.remindAt(madrid(23, 9, 59), HOUR)).isEqualTo(madrid(22, 21, 0));
        // Fuera del descanso, una hora antes, como siempre.
        assertThat(QuietHours.remindAt(madrid(23, 10, 0), HOUR)).isEqualTo(madrid(23, 9, 0));
        assertThat(QuietHours.remindAt(madrid(23, 0, 30), HOUR)).isEqualTo(madrid(22, 23, 30));
        // Entre la última pasada y la medianoche no se puede esperar.
        assertThat(QuietHours.remindAt(madrid(23, 0, 59), HOUR)).isEqualTo(madrid(22, 23, 45));
        assertThat(QuietHours.remindAt(madrid(23, 2, 0), Duration.ofHours(24))).isEqualTo(madrid(21, 21, 0));
    }

    /** Cada cuarto de hora de cierre durante dos días, con una pasada cada cinco minutos. */
    @Test
    void everyClosingTimeGetsAReminderInWakingHoursAndWithinTheHorizon() {
        for (Instant lock = madrid(23, 0, 0); lock.isBefore(madrid(25, 0, 0)); lock = lock.plusSeconds(60)) {
            Instant first = null;
            for (Instant now = lock.minus(Duration.ofHours(15)).plusSeconds(97); now.isBefore(lock); now = now.plus(PASS)) {
                if (!QuietHours.isReminderDue(lock, HOUR, now)) continue;
                assertThat(QuietHours.horizon(now, HOUR)).isAfterOrEqualTo(lock);
                if (first == null) first = now;
            }
            assertThat(first).as("cierre %s", lock).isNotNull();
            assertThat(QuietHours.isQuiet(first)).isFalse();
        }
    }

    @Test
    void theClockChangeDoesNotMoveTheRest() {
        // El 28 de marzo de 2027 a las 2:00 pasan a ser las 3:00.
        Instant lock = AppTime.fromLocal(LocalDateTime.of(2027, 3, 28, 5, 0));
        assertThat(QuietHours.remindAt(lock, HOUR)).isEqualTo(AppTime.fromLocal(LocalDateTime.of(2027, 3, 27, 21, 0)));
        assertThat(QuietHours.nextWakeUp(lock)).isEqualTo(AppTime.startOfDay(LocalDate.of(2027, 3, 28))
                .plus(Duration.ofHours(8)));
    }

    @Test
    void saysWhenItClosesWithoutConfusingTheDay() {
        assertThat(QuietHours.closingTime(madrid(22, 21, 30), madrid(22, 20, 30))).isEqualTo("a las 21:30");
        assertThat(QuietHours.closingTime(madrid(23, 2, 0), madrid(22, 21, 0))).isEqualTo("esta noche a las 02:00");
        assertThat(QuietHours.closingTime(madrid(23, 9, 30), madrid(22, 21, 0))).isEqualTo("mañana a las 09:30");
    }

    @Test
    void liveGameAlertsDoNotRest() {
        assertThat(QuietHours.appliesTo("prediction-reminder")).isTrue();
        assertThat(QuietHours.appliesTo("matchday-finished-5")).isTrue();
        assertThat(QuietHours.appliesTo("poker-clock-5")).isFalse();
        assertThat(QuietHours.appliesTo("score-day-5")).isFalse();
        assertThat(QuietHours.appliesTo(null)).isFalse();
    }
}
