package app.porrapp.service.league;

import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.KnockoutRound;
import app.porrapp.model.Match;
import app.porrapp.model.MatchStatusNormalized;
import app.porrapp.repository.MatchRepository;
import app.porrapp.service.prediction.MatchSelectionService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Si una liga ya ha terminado: se ha jugado todo lo que cuenta para ella y no queda nada por llegar.
 * Vale para cualquier deporte, porque solo mira el calendario de la liga (sus competiciones y, si elige
 * partidos, los elegidos). Lo dice en cuanto se juega el último partido, sin esperar a que el proveedor abra
 * la temporada siguiente y se archive la jugada ({@link LeagueSeasons#ended}), que también la da por terminada.
 */
@Service
@RequiredArgsConstructor
public class LeagueClosure {

    /**
     * Margen tras el último partido cuando el calendario no dice por sí solo que ha acabado: el proveedor
     * publica la ronda o la velada siguiente bastante antes.
     */
    static final Duration SETTLED_AFTER = Duration.ofDays(7);

    /**
     * El mismo margen en un cuadro propio con cruces por crear (la final, dos semanas después de las semifinales):
     * no hay ganador hasta jugarlos, y solo pasado este tiempo se da por abandonado.
     */
    static final Duration ABANDONED_AFTER = Duration.ofDays(30);

    private static final Pattern CUSTOM_ROUND = Pattern.compile("bracket-([1-9][0-9]?)");

    private final MatchRepository matchRepository;
    private final MatchSelectionService matchSelectionService;
    private final LeagueSeasons leagueSeasons;

    @Transactional(readOnly = true)
    public boolean isFinished(Edition edition, Instant now) {
        return isFinished(edition, now, null);
    }

    /**
     * Como {@link #isFinished(Edition, Instant)}, sin la consulta de «¿le queda algún partido por jugar?» si quien
     * llama ya la ha hecho para varias ligas a la vez.
     *
     * @param openCompetitions las competiciones con algún partido por jugar, entre las de la liga; null para
     *                         consultarlo aquí. Si no es null tiene que cubrir las competiciones de la liga
     */
    @Transactional(readOnly = true)
    public boolean isFinished(Edition edition, Instant now, Set<Long> openCompetitions) {
        if (edition == null || edition.getCompetition() == null) return false;
        if (leagueSeasons.ended(edition)) return true;
        // Tenis de varios torneos: entre uno y otro no queda nada pendiente y la liga sigue. Acaba con su
        // temporada, cuando se archivan sus torneos.
        if (edition.getTennisScope() != null) return false;
        // Lo habitual es una liga en juego: se descarta con una consulta, sin cargar su calendario. Si elige
        // partidos, los suyos pueden haber acabado aunque la competición siga.
        // Una temporada completa acaba con su final: su calendario es el de la competición entera, eliminatorias
        // incluidas, aunque sus jornadas solo sean las de la fase regular.
        boolean season = edition.getPoolFormat() == app.porrapp.model.PoolFormat.SEASON;
        if (season || !MatchSelectionService.selects(edition)) {
            List<Long> competitionIds = MatchSelectionService.competitionIds(matchSelectionService, edition);
            if (openCompetitions != null ? competitionIds.stream().anyMatch(openCompetitions::contains)
                    : matchRepository.existsOpenInCompetitions(competitionIds)) {
                return false;
            }
        }
        List<Match> calendar = season ? matchRepository.findByCompetitionId(edition.getCompetition().getId())
                : MatchSelectionService.leagueCalendar(matchSelectionService, edition, matchRepository::findByCompetitionId);
        return isFinished(edition, calendar, now);
    }

    /**
     * Terminada si todos sus partidos se han jugado (o se cancelaron), alguno se jugó con la liga ya creada
     * y no va a llegar ninguno más: el último es una final, el calendario se conoce entero desde el
     * principio o ha pasado {@link #SETTLED_AFTER} desde el último ({@link #ABANDONED_AFTER} si a un cuadro propio le
     * faltan cruces).
     */
    static boolean isFinished(Edition edition, List<Match> calendar, Instant now) {
        if (calendar.isEmpty() || !allClosed(calendar)) return false;
        Competition competition = edition.getCompetition();
        boolean own = competition.getOwnerLeague() != null;
        if (own && customFinalPlayed(calendar)) return true;
        Match last = calendar.stream()
                .filter(match -> match.getMatchDate() != null && Boolean.TRUE.equals(match.getFinished()))
                .max(Comparator.comparing(Match::getMatchDate))
                .orElse(null);
        if (last == null) return false;
        // Una liga creada con la temporada ya jugada espera a la siguiente (los playoffs de la NBA del año que viene).
        Instant created = edition.getCreatedAt();
        if (!own && created != null && !last.getMatchDate().isAfter(created)) return false;
        // En la UFC «final» solo puede ser parte del nombre de una velada.
        if (KnockoutRound.fromLabel(last.getRound()) == KnockoutRound.FINAL
                && !Competition.EVENTS_FORMAT.equals(competition.getFormatType())) {
            return true;
        }
        boolean fixedCalendar = calendar.stream().map(Match::getCompetition).filter(Objects::nonNull).distinct()
                .allMatch(LeagueClosure::hasFixedCalendar);
        boolean bracketStarted = own && calendar.stream()
                .anyMatch(match -> match.getRound() != null && CUSTOM_ROUND.matcher(match.getRound()).matches());
        return fixedCalendar || last.getMatchDate().isBefore(now.minus(bracketStarted ? ABANDONED_AFTER : SETTLED_AFTER));
    }

    /**
     * El descanso de un cuadro propio no se juega ni deja la liga abierta, salvo que en su ronda no haya aún ningún
     * cruce con dos equipos: quien pasa sigue esperando rival.
     */
    private static boolean allClosed(List<Match> calendar) {
        Set<String> contested = calendar.stream().filter(match -> match.getAwayTeam() != null)
                .map(Match::getRound).filter(Objects::nonNull).collect(Collectors.toSet());
        return calendar.stream().allMatch(match -> closed(match) || bye(match) && contested.contains(match.getRound()));
    }

    private static boolean bye(Match match) {
        return match.getAwayTeam() == null && match.getHomeTeam() != null && match.getRound() != null
                && match.getCompetition() != null && match.getCompetition().getOwnerLeague() != null
                && CUSTOM_ROUND.matcher(match.getRound()).matches();
    }

    private static boolean closed(Match match) {
        return Boolean.TRUE.equals(match.getFinished()) || match.getStatus() == MatchStatusNormalized.CANCELLED;
    }

    /**
     * Cuadro de una competición personalizada (rondas «bracket-N», con fechas opcionales): se ha jugado su
     * final si están creados los cruces de todas sus rondas. El último de una ronda impar pasa directo aunque su
     * descanso no se haya creado, como se ve en Resultados.
     */
    private static boolean customFinalPlayed(List<Match> calendar) {
        TreeMap<Integer, List<Match>> ties = calendar.stream()
                .filter(match -> match.getRound() != null && CUSTOM_ROUND.matcher(match.getRound()).matches())
                .collect(Collectors.groupingBy(match -> Integer.parseInt(match.getRound().substring("bracket-".length())),
                        TreeMap::new, Collectors.toList()));
        if (ties.isEmpty()) return false;
        int arriving = ties.firstEntry().getValue().size();
        for (int round = ties.firstKey() + 1; arriving > 1 || round <= ties.lastKey(); round++) {
            List<Match> created = ties.getOrDefault(round, List.of());
            boolean restMissing = arriving % 2 == 1 && created.stream().noneMatch(LeagueClosure::bye);
            int needed = (arriving + 1) / 2;
            if (created.size() + (restMissing ? 1 : 0) < needed) return false;
            // Puede haber más: equipos que entran en esta ronda.
            arriving = Math.max(needed, created.size());
        }
        return true;
    }

    /**
     * Ligas regulares y la Fórmula 1: todas sus jornadas o carreras se importan al empezar la temporada. No
     * las que siguen con eliminatorias (la Champions), que se sortean ronda a ronda, ni las personalizadas,
     * a las que su administrador puede añadir partidos.
     */
    private static boolean hasFixedCalendar(Competition competition) {
        if (competition.getOwnerLeague() != null || competition.hasOwnBracket()) return false;
        return "LEAGUE".equals(competition.getFormatType()) || competition.isFormulaOne();
    }
}
