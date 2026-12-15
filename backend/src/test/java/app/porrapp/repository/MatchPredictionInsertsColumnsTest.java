package app.porrapp.repository;

import app.porrapp.model.MatchPrediction;
import jakarta.persistence.Id;
import jakarta.persistence.Transient;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * La inserción en bloque escribe sus columnas a mano. Si a un pronóstico se le añade un campo y no se
 * añade aquí, se guardaría vacío sin que nada avise: este test lo impide.
 */
class MatchPredictionInsertsColumnsTest {

    @Test
    void laInsercionEnBloqueEscribeTodosLosCamposDelPronostico() {
        List<String> persisted = Arrays.stream(MatchPrediction.class.getDeclaredFields())
                .filter(field -> !Modifier.isStatic(field.getModifiers()))
                .filter(field -> !field.isAnnotationPresent(Transient.class))
                .filter(field -> !field.isAnnotationPresent(Id.class))
                .map(Field::getName)
                .toList();

        assertThat(MatchPredictionInsertsImpl.COLUMNS.length)
                .as("columnas de la inserción en bloque frente a los campos de MatchPrediction: %s", persisted)
                .isEqualTo(persisted.size());
    }
}
