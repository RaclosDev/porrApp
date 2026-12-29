package app.porrapp.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;

/**
 * Situación del usuario en una de sus ligas, para las tarjetas de Inicio y Mis ligas.
 *
 * @param groupId            liga
 * @param rank               posición (con empates), o null si aún no participa
 * @param points             puntos totales, o null si aún no participa
 * @param participants       participantes del ranking
 * @param pendingPredictions partidos abiertos de los próximos días sin predicción del usuario (en superviviente,
 *                           1 si falta elegir equipo) y, en una temporada completa, las zonas de la clasificación
 *                           si están abiertas y sin acabar; 0 en las ligas que no se predicen partido a partido
 * @param finished           la liga ha terminado: se ha jugado todo lo que cuenta para ella
 * @param completed          no queda nada por predecir y el usuario sí ha predicho lo que tocaba
 * @param nextPoker          en una liga de póker, el torneo en juego o el próximo; null si no hay
 * @param nextLockAt         en las ligas por jornadas, superviviente y temporada completa, cuándo se cierra lo primero
 *                           que el usuario aún puede poner o cambiar; null si no le queda nada abierto
 */
public record LeagueSummaryDTO(Long groupId, Integer rank, Integer points, int participants,
                               int pendingPredictions, boolean finished, boolean completed,
                               @JsonInclude(JsonInclude.Include.NON_NULL) NextPoker nextPoker,
                               @JsonInclude(JsonInclude.Include.NON_NULL) Instant nextLockAt) {

    public LeagueSummaryDTO(Long groupId, Integer rank, Integer points, int participants,
                            int pendingPredictions, boolean finished) {
        this(groupId, rank, points, participants, pendingPredictions, finished, false, null, null);
    }

    /** Día y hora (null si no se ha dicho) del torneo y si ya se está jugando. */
    public record NextPoker(LocalDate date, LocalTime time, boolean playing) {
    }
}
