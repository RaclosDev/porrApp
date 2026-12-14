package app.porrapp.service.league;

import app.porrapp.dto.PokerDTO.Result;
import app.porrapp.model.PokerSession;

import java.util.List;

/** Los resultados de un torneo de póker cerrado, para quien los necesita fuera de la liga (la copia de datos). */
public final class PokerResults {

    private PokerResults() {
    }

    /** Puesto, lo pagado, premio y puntos de cada jugador, igual que los ve la liga; vacío si no está cerrado. */
    public static List<Result> of(PokerSession session) {
        return PokerTournament.view(session, 0).results();
    }
}
