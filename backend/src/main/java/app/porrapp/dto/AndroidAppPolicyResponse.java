package app.porrapp.dto;

/** Qué versiones de la app de Android se admiten: por debajo de {@code minVersion} hay que actualizar. 0: todas. */
public record AndroidAppPolicyResponse(int minVersion) {
}
