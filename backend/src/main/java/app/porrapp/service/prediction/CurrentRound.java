package app.porrapp.service.prediction;

import app.porrapp.model.Edition;
import app.porrapp.model.Match;
import app.porrapp.util.LateMatches;
import app.porrapp.util.MatchRound;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Jornada en curso de una liga y sus partidos, también los de otras jornadas que se juegan con ella. */
record CurrentRound(String label, List<Match> matches) {

    private static final Pattern MATCHDAY =
            Pattern.compile("^(?:jornada|semana)\\s+(\\d+)$", Pattern.CASE_INSENSITIVE);

    /** Aquí, sin fecha va primero. */
    private static final Comparator<Match> BY_DATE = Comparator
            .comparing((Match m) -> m.getMatchDate() == null ? Instant.EPOCH : m.getMatchDate())
            .thenComparing(Match.BY_DATE);

    /**
     * La jornada en curso de una liga: la de número más bajo con algún partido por jugar en su fecha o, si
     * ya se jugó todo, la última. Con ella van los partidos de otras jornadas que se juegan antes de que
     * acabe: los aplazados de una anterior y los adelantados de una posterior (dos de la 23 jugados antes
     * de la 15). Es la misma regla con la que la web elige la jornada de la portada.
     */
    static CurrentRound of(Edition edition, List<Match> matches) {
        Map<String, List<Match>> byRound = new LinkedHashMap<>();
        matches.stream()
                .sorted(BY_DATE)
                .forEach(m -> byRound.computeIfAbsent(MatchRound.label(edition, m), label -> new ArrayList<>()).add(m));
        String label = byRound.entrySet().stream()
                .filter(entry -> LateMatches.hasOnTimeMatchToPlay(entry.getValue()))
                .min(Comparator.comparingInt(entry -> matchdayNumber(entry.getKey())))
                .map(Map.Entry::getKey)
                .orElse(null);
        if (label == null) {
            // Solo quedan aplazados: su jornada vuelve a ser la actual.
            String fallback = byRound.entrySet().stream()
                    .filter(entry -> entry.getValue().stream().anyMatch(LateMatches::isStillToPlay))
                    .map(Map.Entry::getKey)
                    .findFirst()
                    .orElseGet(() -> byRound.isEmpty() ? null : new ArrayList<>(byRound.keySet()).getLast());
            return new CurrentRound(fallback, fallback == null ? List.of() : byRound.get(fallback));
        }
        List<Match> current = byRound.get(label);
        int number = matchdayNumber(label);
        Instant end = current.stream().map(Match::getMatchDate).filter(Objects::nonNull)
                .max(Comparator.naturalOrder()).orElse(Instant.EPOCH);
        List<Match> result = new ArrayList<>(current);
        byRound.forEach((other, round) -> {
            if (other.equals(label)) return;
            boolean later = number != Integer.MAX_VALUE && matchdayNumber(other) != Integer.MAX_VALUE
                    && matchdayNumber(other) > number;
            round.stream()
                    .filter(m -> m.getMatchDate() != null && !m.getMatchDate().isAfter(end))
                    .filter(m -> LateMatches.isLate(m, round) || (later && LateMatches.isStillToPlay(m)))
                    .forEach(result::add);
        });
        result.sort(BY_DATE);
        return new CurrentRound(label, result);
    }

    /** Número de «Jornada 15»; las que no lo llevan empatan y conservan su orden por fecha. */
    private static int matchdayNumber(String label) {
        Matcher m = MATCHDAY.matcher(label == null ? "" : label.trim());
        return m.matches() ? Integer.parseInt(m.group(1)) : Integer.MAX_VALUE;
    }

    /** El partido es de otra jornada: un aplazado de una anterior o un adelantado de una posterior. */
    boolean isFromOtherRound(Edition edition, Match match) {
        return label != null && !label.equals(MatchRound.label(edition, match));
    }
}
