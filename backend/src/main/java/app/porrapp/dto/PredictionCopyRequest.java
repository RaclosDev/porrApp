package app.porrapp.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Copiar las predicciones propias de una jornada de una liga a otra. */
public record PredictionCopyRequest(
        @NotNull(message = "Falta la liga de origen") Long fromGroupId,
        @NotNull(message = "Falta la liga de destino") Long toGroupId,
        @NotBlank(message = "Falta la jornada") @Size(max = 120, message = "Jornada no válida") String round) {
}
