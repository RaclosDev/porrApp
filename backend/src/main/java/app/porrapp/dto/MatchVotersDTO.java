package app.porrapp.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/**
 * Quién ha pronosticado cada signo de un partido cuyos pronósticos ya se ven.
 *
 * @param home miembros que pronostican la victoria local (1)
 * @param draw miembros que pronostican empate (X)
 * @param away miembros que pronostican la victoria visitante (2)
 * @param twoWay    el deporte no tiene empate: solo se elige quién gana
 * @param scorePick el marcador (o los sets, o las partidas) también se predice, así que se enseña el de cada uno
 */
public record MatchVotersDTO(Long matchId, List<Voter> home, List<Voter> draw, List<Voter> away, boolean twoWay,
                             boolean scorePick) {

    /**
     * Un miembro con su nombre y foto públicos en la liga y, si lo dio, el detalle de su pronóstico.
     *
     * @param homeScore marcador, sets o partidas del local
     * @param method    pelea de la UFC: método elegido
     * @param round     pelea de la UFC: asalto elegido
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Voter(Long userId, String name, @JsonInclude String avatarUrl, Integer homeScore, Integer awayScore,
                        String method, Integer round) {
        public Voter(Long userId, String name, String avatarUrl) {
            this(userId, name, avatarUrl, null, null, null, null);
        }
    }
}
