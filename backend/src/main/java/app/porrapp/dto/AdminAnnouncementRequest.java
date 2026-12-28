package app.porrapp.dto;

import java.util.List;

/**
 * Aviso push del administrador: ligas destinatarias, título y texto. {@code path} es la pantalla de la app
 * que se abre al tocarlo (por ejemplo {@code /poker/salon-de-la-fama}); sin él se abre el inicio. Con
 * {@code androidOnly} va solo a los móviles con la app de Android: a los de esas ligas o, sin ligas, a todos.
 */
public record AdminAnnouncementRequest(List<Long> leagueIds, String title, String body, String path,
                                       Boolean androidOnly) {

    public AdminAnnouncementRequest(List<Long> leagueIds, String title, String body, String path) {
        this(leagueIds, title, body, path, null);
    }

    public AdminAnnouncementRequest(List<Long> leagueIds, String title, String body) {
        this(leagueIds, title, body, null, null);
    }
}
