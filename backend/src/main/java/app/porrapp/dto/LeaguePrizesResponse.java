package app.porrapp.dto;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * @param config  null mientras quien administra no haya puesto los premios
 * @param version cambia con cada guardado; se devuelve al guardar para no pisar lo de otra persona. 0 sin premios
 * @param leavers quien se fue de la liga, del último al primero: sigue contando en los pagos que ya habían acabado
 */
public record LeaguePrizesResponse(LeaguePrizesConfig config, long version, List<Leaver> leavers) {

    /**
     * @param key    la misma que en {@link LeaguePrizesConfig#excluded()}
     * @param points sus puntos en cada jornada que había acabado cuando se fue; con la clave vacía, los de la
     *               general si la liga ya había terminado
     */
    public record Leaver(String key, String name, Instant joinedAt, Instant unpaidSince, Instant paidSince,
                         Instant unpaidBefore, Map<String, Integer> points) {
    }
}
