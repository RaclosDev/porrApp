package app.porrapp.service.tournament;

import app.porrapp.dto.LeagueStandingDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.SeasonFormat;
import app.porrapp.model.SeasonStanding;
import app.porrapp.repository.CompetitionRepository;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.SeasonStandingRepository;
import app.porrapp.service.prediction.ScoreInvalidationService;
import app.porrapp.service.sync.EventRounds;
import app.porrapp.util.LateMatches;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Congela la clasificación final de la fase regular de las competiciones que se juegan por fases (la fase de
 * liga de la Champions, la temporada regular de la NBA…) en cuanto todos los equipos de una tabla han jugado
 * sus partidos: el puesto y la zona de cada uno quedan guardados para corregir las predicciones de zonas.
 * <p>
 * Usa el puesto oficial del proveedor, que ya aplica los desempates del reglamento; la clasificación calculada
 * que se enseña cuando no responde no se congela nunca, ni tampoco con un partido de la fase aún en juego. Una
 * tabla con algún equipo que no casa con el catálogo no se congela: puntuaría con el equipo equivocado. Se queda
 * en el registro de errores y se vuelve a intentar en la siguiente pasada.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SeasonStandingsFreezer {

    private final CompetitionRepository competitionRepository;
    private final CompetitionService competitionService;
    private final SeasonStandingRepository seasonStandingRepository;
    private final ScoreInvalidationService scoreInvalidationService;
    private final MatchRepository matchRepository;

    /** Un partido sin terminar de hace más tiempo es un resto del calendario, no uno que se esté jugando. */
    private static final Duration STILL_PLAYING = Duration.ofDays(2);

    @Scheduled(initialDelay = 300_000, fixedDelay = 3_600_000)
    @SchedulerLock(name = "seasonStandingsFreezer", lockAtMostFor = "PT30M", lockAtLeastFor = "PT5M")
    public void freezeFinishedTables() {
        for (Competition competition : competitionRepository.findByExternalIdIn(SeasonFormat.phasedExternalIds())) {
            try {
                int frozen = freeze(competition, Instant.now());
                if (frozen > 0) {
                    log.info("{}: congelada la clasificación final de {} tablas", competition.getName(), frozen);
                }
            } catch (RuntimeException e) {
                // Una competición con datos que no se esperan no deja sin congelar a las demás.
                log.error("No se pudo congelar la clasificación de {}", competition.getName(), e);
            }
        }
    }

    /** @return tablas congeladas en esta pasada */
    public int freeze(Competition competition, Instant now) {
        SeasonFormat format = SeasonFormat.of(competition);
        if (format == null || !format.phased() || competition.isArchived()) return 0;
        Map<String, List<LeagueStandingDTO>> tables = competitionService.getStandings(competition.getId()).stream()
                .collect(Collectors.groupingBy(SeasonStandingsFreezer::tableKey, LinkedHashMap::new, Collectors.toList()));
        Set<String> frozen = seasonStandingRepository.findFrozenTables(competition.getId());
        int count = 0;
        Boolean playing = null;
        for (Map.Entry<String, List<LeagueStandingDTO>> table : tables.entrySet()) {
            if (table.getValue().stream().anyMatch(LeagueStandingDTO::isCalculated)) continue;
            if (frozen.contains(table.getKey()) || !finished(format, table.getValue())) continue;
            // El proveedor puede contar ya como jugado el partido que aún está en juego.
            if (playing == null) playing = stillPlaying(competition, now);
            if (playing) continue;
            List<LeagueStandingDTO> unknown = table.getValue().stream().filter(row -> row.getTeamId() == null).toList();
            if (!unknown.isEmpty()) {
                // Recién dada de alta: su tabla llega antes que sus equipos, que se importan en la barrida diaria.
                if (matchRepository.countByCompetitionId(competition.getId()) == 0) return count;
                log.error("{}: la tabla «{}» ha terminado pero {} equipos no casan con el catálogo ({}); no se congela",
                        competition.getName(), table.getKey(), unknown.size(),
                        unknown.stream().map(LeagueStandingDTO::getTeamName).collect(Collectors.joining(", ")));
                continue;
            }
            seasonStandingRepository.saveAll(table.getValue().stream()
                    .map(row -> new SeasonStanding(
                            new SeasonStanding.Key(competition.getId(), table.getKey(), row.getTeamId()),
                            row.getRank(), row.getZone() == null ? null : row.getZone().key(), now))
                    .toList());
            count++;
        }
        if (count > 0) scoreInvalidationService.invalidateCompetition(competition.getId());
        return count;
    }

    /** Algún partido de la fase regular ha empezado y no consta como terminado. */
    private boolean stillPlaying(Competition competition, Instant now) {
        return matchRepository.findByCompetitionId(competition.getId()).stream()
                .filter(match -> LateMatches.isStillToPlay(match) && !EventRounds.isKnockout(match.getRound()))
                .anyMatch(match -> match.getMatchDate() != null && !match.getMatchDate().isAfter(now)
                        && match.getMatchDate().isAfter(now.minus(STILL_PLAYING)));
    }

    /**
     * La fase regular de la tabla ha terminado: todos sus equipos han jugado los partidos del formato y la tabla
     * llega al último puesto que nombra alguna zona (una tabla a medio llegar del proveedor no cuenta).
     */
    static boolean finished(SeasonFormat format, List<LeagueStandingDTO> rows) {
        if (rows.isEmpty()) return false;
        int expected = format.zones().stream().mapToInt(SeasonFormat.Zone::to).filter(to -> to > 0).max().orElse(0);
        return rows.size() >= expected && rows.stream().allMatch(row -> row.getGamesPlayed() >= format.games());
    }

    /** Tabla de la fila: la del proveedor y, si no la da, su grupo. */
    static String tableKey(LeagueStandingDTO row) {
        return row.getTableKey();
    }
}
