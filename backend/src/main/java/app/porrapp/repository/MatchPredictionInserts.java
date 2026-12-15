package app.porrapp.repository;

import app.porrapp.model.MatchPrediction;

import java.util.Collection;

/** Escritura en bloque de pronósticos de partido nuevos. */
public interface MatchPredictionInserts {

    /**
     * Inserta pronósticos nuevos (sin id) con una sola sentencia por cada 200: los ids son {@code IDENTITY} y
     * Hibernate no agrupa esas inserciones, así que guardarlos con {@code save} costaba una sentencia por fila.
     * Los pronósticos no quedan gestionados por la sesión ni reciben su id. Falla, como {@code save}, si ya
     * existe un pronóstico de esa porra para ese partido.
     */
    void insertAll(Collection<MatchPrediction> predictions);
}
