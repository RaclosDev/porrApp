package app.porrapp.service.sync;

import app.porrapp.model.Competition;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Acumula lo que cambia durante una sincronización o importación. */
public final class SyncBatch {
    final Competition competition;
    final boolean atomic;
    private final List<Runnable> notifications = new ArrayList<>();
    int teamsUpdated;
    int matchesUpdated;
    /** Partidos en los que solo ha cambiado el reloj de juego. */
    int clockUpdated;
    private boolean resultsChanged;
    /**
     * Hay que repasar quién pasa las eliminatorias sin ganador ({@link MatchEventProcessor#resolveQualifiers}): ha entrado un
     * equipo en una eliminatoria o ha terminado una sin ganador. Una importación entera siempre lo repasa.
     */
    boolean qualifiersPending;
    private final List<String> errors = new ArrayList<>();
    /** Lo que solo se hace una vez por pasada (p. ej. revisar la cartelera de una velada). */
    private final Set<String> done = new HashSet<>();

    /** Equipos ya ligados a la competición; se leen una vez por pasada, al ligar el primero. */
    Set<Long> participants;

    /** @return true la primera vez que se pide {@code key} en esta pasada */
    boolean firstTime(String key) { return done.add(key); }

    void recordError(String error) { errors.add(error); }
    boolean hasErrors() { return !errors.isEmpty(); }
    String errorMessage() { return String.join("; ", errors); }

    public SyncBatch(Competition competition) {
        this(competition, false);
    }

    SyncBatch(Competition competition, boolean atomic) {
        this.competition = competition;
        this.atomic = atomic;
        this.qualifiersPending = atomic;
    }

    void notifyScore(Runnable notification) {
        if (atomic) notifications.add(notification);
        else notification.run();
    }

    void publishNotifications() {
        notifications.forEach(Runnable::run);
        notifications.clear();
    }

    public int teamsUpdated() {
        return teamsUpdated;
    }

    public int matchesUpdated() {
        return matchesUpdated;
    }

    public int clockUpdated() {
        return clockUpdated;
    }

    public String competitionName() {
        return competition != null ? competition.getName() : null;
    }

    /**
     * Si ha cambiado algún resultado: equipos, marcador final, ganador, fin del partido o las
     * tarjetas de un partido terminado (el fair play desempata los grupos).
     */
    public boolean resultsChanged() {
        return resultsChanged;
    }

    void markResultsChanged() {
        resultsChanged = true;
    }
}
