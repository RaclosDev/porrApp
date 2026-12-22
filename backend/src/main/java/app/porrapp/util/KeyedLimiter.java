package app.porrapp.util;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Cuenta sucesos por clave (un email, una IP, un usuario) en una ventana fija, en memoria (como
 * {@code RateLimitingFilter}).
 * Si se llena, se vacía entero: mejor perder la cuenta que quedarse sin memoria.
 */
public final class KeyedLimiter {

    private static final int MAX_TRACKED = 50_000;

    private record Window(Instant start, int count) {
    }

    private final Map<String, Window> windows = new ConcurrentHashMap<>();
    private final int max;
    private final Duration window;
    private final Clock clock;

    public KeyedLimiter(int max, Duration window, Clock clock) {
        this.max = max;
        this.window = window;
        this.clock = clock;
    }

    /** Si ya se han contado {@code max} sucesos en la ventana actual. */
    public boolean exhausted(String key) {
        Window current = windows.get(key);
        return current != null && !expired(current) && current.count() >= max;
    }

    /** Cuenta un suceso. */
    public void record(String key) {
        if (windows.size() >= MAX_TRACKED && !windows.containsKey(key)) {
            windows.clear();
        }
        windows.compute(key, (k, current) -> current == null || expired(current)
                ? new Window(clock.instant(), 1)
                : new Window(current.start(), current.count() + 1));
    }

    /** Cuenta un suceso si queda hueco. Devuelve si lo había. */
    public boolean tryRecord(String key) {
        boolean[] allowed = {false};
        if (windows.size() >= MAX_TRACKED && !windows.containsKey(key)) {
            windows.clear();
        }
        windows.compute(key, (k, current) -> {
            if (current == null || expired(current)) {
                allowed[0] = true;
                return new Window(clock.instant(), 1);
            }
            if (current.count() >= max) {
                return current;
            }
            allowed[0] = true;
            return new Window(current.start(), current.count() + 1);
        });
        return allowed[0];
    }

    public void reset(String key) {
        windows.remove(key);
    }

    private boolean expired(Window current) {
        return !clock.instant().isBefore(current.start().plus(window));
    }
}
