package app.porrapp.dto;

/**
 * Lo que mover la fecha de un partido o quitar su resultado haría con las predicciones. En los dos casos quien lo
 * hace ya no puede cambiar la suya.
 *
 * @param closes  se cierran predicciones que estaban abiertas
 * @param reopens se vuelven a abrir para los demás
 */
public record MatchChangeEffect(boolean closes, boolean reopens) {
    public static final MatchChangeEffect NONE = new MatchChangeEffect(false, false);
}
