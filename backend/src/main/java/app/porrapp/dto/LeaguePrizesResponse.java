package app.porrapp.dto;

/**
 * @param config  null mientras quien administra no haya puesto los premios
 * @param version cambia con cada guardado; se devuelve al guardar para no pisar lo de otra persona. 0 sin premios
 */
public record LeaguePrizesResponse(LeaguePrizesConfig config, long version) {
}
