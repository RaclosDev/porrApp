package app.porrapp.service.prediction;

import app.porrapp.dto.LeagueStandingDTO;
import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.SeasonFormat;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.SeasonStanding;
import app.porrapp.repository.MatchRepository;
import app.porrapp.repository.SeasonStandingRepository;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.service.tournament.CompetitionService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Predicción de zonas de una liga de temporada completa: en qué zona del formato de temporada acaba cada equipo
 * de la fase regular (octavos, playoff, eliminado…). Se elige antes de que empiece la fase regular, se cierra con
 * su primer partido y puntúa con la clasificación congelada al terminarla ({@code SeasonStandingsFreezer}).
 */
@Service
@RequiredArgsConstructor
public class SeasonStandingsService {

    private final CompetitionService competitionService;
    private final SeasonStandingRepository seasonStandingRepository;
    private final MatchRepository matchRepository;

    /** Puntos de las zonas y lo que se apunta en el historial de la porra. */
    public record Score(int points, List<ParticipantScoreDTO.LogEntry> log) {
        static final Score NONE = new Score(0, List.of());
    }

    /**
     * Cuándo se cierra la predicción de zonas: al empezar el primer partido de la fase regular, con el margen de
     * cierre de la liga. Null si aún no hay partidos de la fase regular.
     */
    public Instant lockAt(Edition edition) {
        return lockAt(edition, matchRepository);
    }

    /** {@link #lockAt(Edition)} con el repositorio de partidos de quien llama. */
    public static Instant lockAt(Edition edition, MatchRepository matches) {
        if (!edition.playsPhase(SeasonPhase.STANDINGS) || edition.getCompetition() == null) return null;
        Instant first = matches.findFirstRegularPhaseDate(edition.getCompetition().getId());
        return first == null ? null : first.minus(Duration.ofMinutes(Math.max(0, edition.getLockOffsetMinutes())));
    }

    /** La predicción de zonas ya está cerrada. */
    public boolean locked(Edition edition, Instant now) {
        Instant lockAt = lockAt(edition);
        return lockAt != null && !now.isBefore(lockAt);
    }

    /** Tablas de la fase regular con los equipos que entran en la predicción: los que casan con el catálogo. */
    public Map<String, List<LeagueStandingDTO>> tables(Competition competition) {
        return competitionService.getStandings(competition.getId()).stream()
                .filter(row -> row.getTeamId() != null)
                .collect(Collectors.groupingBy(LeagueStandingDTO::getTableKey, LinkedHashMap::new, Collectors.toList()));
    }

    /** Clasificación congelada de la temporada; vacía mientras no termina la fase regular. */
    public List<SeasonStanding> frozen(Long competitionId) {
        return seasonStandingRepository.findByIdCompetitionId(competitionId);
    }

    /**
     * Comprueba la predicción de zonas: tablas y zonas del formato, equipos de su tabla sin repetir y, como mucho,
     * las plazas de cada zona. Se puede guardar a medias; solo una tabla completa puntúa la zona que se deduce.
     *
     * @throws BusinessException si no es válida
     */
    public void validate(Edition edition, Map<String, Map<String, List<Long>>> standings) {
        if (standings == null || standings.isEmpty()) return;
        if (!edition.playsPhase(SeasonPhase.STANDINGS)) throw invalid("Esta liga no predice la clasificación");
        SeasonFormat format = SeasonFormat.of(edition.getCompetition());
        if (format == null || !format.allowsSeasonPool()) throw invalid("Esta competición no tiene zonas que predecir");
        Map<String, List<LeagueStandingDTO>> tables = tables(edition.getCompetition());
        Map<String, SeasonFormat.Zone> picked = format.pickedZones().stream()
                .collect(Collectors.toMap(SeasonFormat.Zone::key, zone -> zone));
        for (Map.Entry<String, Map<String, List<Long>>> table : standings.entrySet()) {
            List<LeagueStandingDTO> rows = tables.get(table.getKey());
            if (rows == null) throw invalid("La tabla «" + table.getKey() + "» no es de esta competición");
            Set<Long> teams = rows.stream().map(LeagueStandingDTO::getTeamId).collect(Collectors.toSet());
            Set<Long> seen = new HashSet<>();
            for (Map.Entry<String, List<Long>> zone : (table.getValue() == null
                    ? Map.<String, List<Long>>of() : table.getValue()).entrySet()) {
                SeasonFormat.Zone definition = picked.get(zone.getKey());
                if (definition == null) throw invalid("La zona «" + zone.getKey() + "» no se elige");
                List<Long> chosen = zone.getValue() == null ? List.of() : zone.getValue();
                if (chosen.size() > SeasonFormat.places(definition, rows.size())) {
                    throw invalid("En «" + definition.label() + "» caben "
                            + SeasonFormat.places(definition, rows.size()) + " equipos");
                }
                for (Long team : chosen) {
                    if (team == null || !teams.contains(team)) throw invalid("Un equipo elegido no juega esta tabla");
                    if (!seen.add(team)) throw invalid("Un equipo está en dos zonas");
                }
            }
        }
    }

    /**
     * Puntos de la predicción de zonas con la clasificación congelada: por cada equipo en la zona predicha. Los
     * de la última zona solo cuentan en una tabla con todas las demás zonas completas (si no, no elegir a nadie
     * acertaría a todos los eliminados).
     */
    public static Score score(Map<String, Map<String, List<Long>>> standings, List<SeasonStanding> frozen,
                              SeasonFormat format, ScoringRuleSet rules) {
        if (standings == null || standings.isEmpty() || frozen == null || frozen.isEmpty() || format == null) {
            return Score.NONE;
        }
        int perTeam = rules.getStandingsZonePoints();
        Map<String, Map<Long, String>> finalZones = new HashMap<>();
        for (SeasonStanding row : frozen) {
            finalZones.computeIfAbsent(row.getId().getTableKey(), key -> new HashMap<>())
                    .put(row.getId().getTeamId(), row.getZoneKey());
        }
        int points = 0;
        List<ParticipantScoreDTO.LogEntry> log = new ArrayList<>();
        for (Map.Entry<String, Map<String, List<Long>>> table : standings.entrySet()) {
            Map<Long, String> actual = finalZones.get(table.getKey());
            if (actual == null || table.getValue() == null) continue;
            int hits = 0;
            Set<Long> placed = new HashSet<>();
            boolean complete = true;
            for (SeasonFormat.Zone zone : format.pickedZones()) {
                List<Long> chosen = table.getValue().getOrDefault(zone.key(), List.of());
                if (chosen.size() < SeasonFormat.places(zone, actual.size())) complete = false;
                for (Long team : chosen) {
                    placed.add(team);
                    if (Objects.equals(actual.get(team), zone.key())) hits++;
                }
            }
            SeasonFormat.Zone last = format.lastZone();
            if (complete && last != null) {
                for (Map.Entry<Long, String> team : actual.entrySet()) {
                    if (!placed.contains(team.getKey()) && last.key().equals(team.getValue())) hits++;
                }
            }
            if (hits == 0 || perTeam == 0) continue;
            points += hits * perTeam;
            String where = table.getKey().isBlank() ? "" : " (" + table.getKey() + ")";
            log.add(ParticipantScoreDTO.LogEntry.builder().stage("standings").amount(hits * perTeam)
                    .msg("Clasificación" + where + ": " + hits + (hits == 1 ? " equipo" : " equipos")
                            + " en su zona").build());
        }
        return new Score(points, log);
    }

    private static BusinessException invalid(String message) {
        return BusinessException.badRequest(message);
    }
}
