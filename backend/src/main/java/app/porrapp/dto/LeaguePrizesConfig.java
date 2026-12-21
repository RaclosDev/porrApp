package app.porrapp.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.Map;

/**
 * Cómo se juega el bote de una porra. PorrApp solo hace las cuentas: el dinero se mueve fuera.
 *
 * @param feeCents         lo que pone cada persona en cada pago, en céntimos
 * @param roundsPerPayment jornadas que cubre cada pago; null si se paga una vez por toda la competición
 * @param fromRound        primera jornada con premio; null, desde el principio
 * @param toRound          última jornada con premio; null, hasta el final
 * @param roundPercent     parte del bote (%) que se reparte jornada a jornada; el resto, al acabar cada pago
 * @param shares           porcentaje del premio de cada puesto, del primero al último; suman 100
 * @param excluded         quién no pone dinero (u + id de usuario o p + id de predicción), por la primera jornada
 *                         del pago desde el que deja de hacerlo; vale hasta el siguiente pago que tenga su lista
 */
public record LeaguePrizesConfig(
        @NotNull(message = "Indica la cuota")
        @Min(value = 1, message = "La cuota tiene que ser mayor que 0")
        @Max(value = 1_000_000, message = "La cuota es demasiado alta")
        Integer feeCents,
        @Min(value = 1, message = "Cada pago cubre al menos una jornada")
        @Max(value = 100, message = "Demasiadas jornadas por pago")
        Integer roundsPerPayment,
        @Size(max = 120, message = "Jornada no válida")
        String fromRound,
        @Size(max = 120, message = "Jornada no válida")
        String toRound,
        @NotNull(message = "Indica qué se premia") @Min(0) @Max(100)
        Integer roundPercent,
        @NotNull(message = "Indica el reparto") @Size(min = 1, max = 10, message = "Se premian entre 1 y 10 puestos")
        List<@NotNull @Min(1) @Max(100) Integer> shares,
        @Size(max = 400, message = "Demasiados pagos")
        Map<@Size(max = 120) String, @NotNull @Size(max = 2000) List<@NotNull @Pattern(regexp = "[up]\\d{1,18}") String>> excluded) {

    public LeaguePrizesConfig {
        excluded = excluded == null ? Map.of() : excluded;
    }

    @JsonIgnore
    @AssertTrue(message = "El reparto tiene que sumar 100 %")
    public boolean isSharesComplete() {
        return shares == null || shares.stream().mapToInt(share -> share == null ? 0 : share).sum() == 100;
    }
}
