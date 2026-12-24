package app.porrapp.service.board;

import app.porrapp.dto.BoardDTO.SideState;
import app.porrapp.model.BoardMatch;
import app.porrapp.model.BoardMatchSide;
import app.porrapp.repository.BoardMatchRepository;
import app.porrapp.repository.BoardMatchSideRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Guarda el resultado de una partida al terminarla (total, puesto y puntos de liga de cada lado) para que el
 * ranking, el historial y las fichas lean resultados ya calculados en vez de rehacer toda la historia.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class BoardResults {

    private final BoardMatchRepository matches;
    private final BoardMatchSideRepository sides;
    private final BoardViews views;

    /** Termina la partida y guarda su resultado; {@code manual} son puestos fijados a mano (lado → puesto). */
    public void finish(BoardViews.MatchData data, Map<Long, Integer> manual, Instant at) {
        finish(data, manual, Map.of(), at);
    }

    /**
     * {@code points}: puntos de liga repartidos a mano, para los juegos que no los calculan solos. Sin ellos valen los
     * que ya se repartieron: una partida reabierta que se cierra sola no los pierde.
     */
    public void finish(BoardViews.MatchData data, Map<Long, Integer> manual, Map<Long, Integer> points, Instant at) {
        BoardMatch match = data.match();
        Map<Long, Integer> given = points == null || points.isEmpty() ? alreadyGiven(data) : points;
        BoardRules.Outcome outcome = BoardRules.evaluate(match.getSheet(), match.getRules(), data.sideIds(),
                data.inputs(), manual == null ? Map.of() : manual, given);
        for (BoardMatchSide side : data.sides()) {
            SideState state = outcome.side(side.getId());
            side.setFinalTotal(state.total());
            side.setPlacement(state.placement());
            side.setLeaguePoints(outcome.leaguePoints().getOrDefault(side.getId(), 0));
        }
        sides.saveAll(data.sides());
        if (match.isPlaying() || match.getFinishedAt() == null) match.setFinishedAt(at);
        match.setStatus(BoardMatch.FINISHED);
        matches.save(match);
    }

    private static Map<Long, Integer> alreadyGiven(BoardViews.MatchData data) {
        return data.sides().stream().filter(side -> side.getLeaguePoints() != null)
                .collect(Collectors.toMap(BoardMatchSide::getId, BoardMatchSide::getLeaguePoints));
    }

    /**
     * Al reabrir, el resultado deja de contar hasta que se vuelva a terminar. Los puntos de liga repartidos a mano
     * no salen de los apuntes: se quedan escritos para corregirlos, y solo cuentan los de las partidas terminadas.
     */
    public void clear(BoardViews.MatchData data, Instant reopenedAt) {
        boolean byHand = "MANUAL".equals(data.match().getRules().system());
        for (BoardMatchSide side : data.sides()) {
            side.setFinalTotal(null);
            side.setPlacement(null);
            if (!byHand) side.setLeaguePoints(null);
        }
        sides.saveAll(data.sides());
        BoardMatch match = data.match();
        match.setStatus(BoardMatch.PLAYING);
        match.setFinishedAt(reopenedAt);
        matches.save(match);
    }

    /** Las partidas copiadas del marcador anterior llegan terminadas sin resultado: se calcula al arrancar. */
    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void backfill() {
        List<Long> pending = sides.findFinishedMatchIdsWithoutResult().stream().distinct().toList();
        if (pending.isEmpty()) return;
        List<BoardMatch> list = matches.findAllById(pending);
        views.loadAll(list).values().forEach(data -> finish(data, Map.of(), data.match().getFinishedAt()));
        log.info("Resultado calculado para {} partidas de juegos de mesa", list.size());
    }
}
