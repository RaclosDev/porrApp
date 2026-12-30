package app.porrapp.service.tournament;

import app.porrapp.model.Match;

import java.util.List;
import java.util.Map;

/** Las jornadas que deduce {@link OfficialMatchdayService} en una liga de América, para los tests de otros paquetes. */
public final class InferredMatchdays {
    private InferredMatchdays() {
    }

    public static Map<Match, Integer> of(List<Match> matches) {
        return OfficialMatchdayService.inferMatchdays(matches, true);
    }

    public static Map<Match, String> groupPhases(List<Match> matches) {
        return OfficialMatchdayService.groupPhases(matches);
    }
}
