package app.porrapp.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/** Versión (versionCode) de la app de Android de Google Play con la que se está usando la cuenta. */
public record AndroidAppVersionRequest(@NotNull @Min(1) @Max(100_000) Integer version) {
}
