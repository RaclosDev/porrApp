package app.porrapp.dto;

import java.util.List;

/**
 * Aviso push del administrador: ligas destinatarias, título y texto. {@code path} es la pantalla de la app
 * que se abre al tocarlo (por ejemplo {@code /poker/salon-de-la-fama}); sin él se abre el inicio.
 */
public record AdminAnnouncementRequest(List<Long> leagueIds, String title, String body, String path) {

    public AdminAnnouncementRequest(List<Long> leagueIds, String title, String body) {
        this(leagueIds, title, body, null);
    }
}
