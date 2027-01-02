package app.porrapp.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

import java.util.UUID;

/**
 * Dinero que se apunta en el saldo de una persona.
 *
 * @param key       {@code u} + id de usuario o {@code p} + id de predicción
 * @param cents     lo que ha puesto; en negativo, lo que se le ha pagado
 * @param requestId una por apunte: repetir el envío no lo duplica
 */
public record CashMoveRequest(
        @NotNull @Pattern(regexp = "[up]\\d{1,18}", message = "Participante no válido") String key,
        @NotNull(message = "Indica la cantidad")
        @Min(value = -1_000_000, message = "La cantidad es demasiado alta")
        @Max(value = 1_000_000, message = "La cantidad es demasiado alta")
        Integer cents,
        @NotNull UUID requestId) {
}
