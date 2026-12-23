package app.porrapp.service.tournament;

import app.porrapp.dto.MatchResponseDTO;
import app.porrapp.model.Fight;
import app.porrapp.model.Match;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/**
 * Los partidos de una competición tal como los recibe la app. Son los mismos para todos y montar la temporada
 * entera cuesta, así que se guardan hasta que cambia algún resultado, el reloj o el calendario.
 */
@Service
@RequiredArgsConstructor
public class SeasonMatches {

    private final MatchService matchService;

    /** Quien llama comprueba antes que la competición es pública. */
    @Cacheable(value = "matches", key = "#competitionId", sync = true)
    public List<MatchResponseDTO> of(Long competitionId) {
        return publicDtos(matchService.getMatchesByCompetition(competitionId));
    }

    public List<MatchResponseDTO> publicDtos(List<Match> matches) {
        List<Match> visible = matchService.publicOnly(matches);
        // Las peleas de la UFC llevan su resultado (ganador, método, asalto y tiempo), no un marcador.
        Map<Long, Fight> fights = matchService.fightsOf(visible);
        return visible.stream().map(m -> MatchResponseDTO.fromEntity(m, fights.get(m.getId()))).toList();
    }
}
