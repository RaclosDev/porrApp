package app.porrapp.service.sync;

import app.porrapp.model.Competition;
import app.porrapp.model.FootballCatalog;
import app.porrapp.model.Team;
import app.porrapp.model.TeamExternalIds;
import app.porrapp.repository.CompetitionTeamRepository;
import app.porrapp.repository.TeamRepository;
import app.porrapp.sports.SportsDataProvider;
import app.porrapp.sports.TennisDataProvider;
import app.porrapp.sports.UfcDataProvider;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/** Equipos, tenistas y luchadores del proveedor: a qué {@link Team} corresponde cada uno y cuáles son nuevos. */
@Component
@RequiredArgsConstructor
public class EventTeams {

    private static final long CACHE_TTL_MS = 3_600_000;

    private final TeamRepository teamRepository;
    private final CompetitionTeamRepository competitionTeamRepository;

    /** Se sustituye entero al refrescar: quien ya tiene el mapa anterior no lo ve vaciarse a medias. */
    private volatile Map<String, Team> cache = new ConcurrentHashMap<>();
    private volatile long lastRefresh = 0;

    /**
     * Equipos del catálogo por su id externo, que es lo que los identifica: dos clubes pueden llamarse igual
     * (el Liverpool inglés y el uruguayo). Por nombre solo están los que aún no tienen id (sembrados sin él)
     * y el comodín. Se refresca cada hora.
     */
    public Map<String, Team> cache() {
        long now = System.currentTimeMillis();
        Map<String, Team> current = cache;
        if (current.isEmpty() || now - lastRefresh > CACHE_TTL_MS) {
            Map<String, Team> fresh = freshCache();
            cache = fresh;
            lastRefresh = now;
            return fresh;
        }
        return current;
    }

    /** Entidades propias de la transacción de importación; nunca publica datos sin confirmar en la caché global. */
    Map<String, Team> freshCache() {
        Map<String, Team> fresh = new ConcurrentHashMap<>();
        teamRepository.findAll().stream().filter(team -> team.getCompetition() == null).forEach(team -> {
            if (team.getExternalId() != null) {
                fresh.put(team.getExternalId(), team);
                return;
            }
            if (team.getName() != null) fresh.put(team.getName(), team);
            if (team.getNameEn() != null) fresh.put(team.getNameEn(), team);
        });
        return fresh;
    }

    void invalidateCache() {
        cache = new ConcurrentHashMap<>();
        lastRefresh = 0;
    }

    /**
     * Guarda los equipos (con escudo) del catálogo de una competición y los liga a ella.
     * <p>
     * A un equipo lo identifica su id externo, no su nombre. Uno nuevo nace con el nombre en español que da
     * el proveedor; uno que ya existe conserva el suyo, aunque el proveedor lo llame distinto: los cuadros de
     * los participantes guardan los nombres y se puntúan comparándolos con el de cada equipo, así que cambiar
     * «EEUU» por «Estados Unidos» dejaría sin puntos a todo el que lo eligió.
     *
     * @return número de equipos importados
     */
    public int importAll(JsonNode teamsNode, Map<String, Team> cache, Competition competition) {
        if (teamsNode == null || !teamsNode.isArray()) return 0;
        SyncBatch batch = new SyncBatch(competition);
        int imported = 0;
        for (JsonNode item : teamsNode) {
            JsonNode t = item.path("team").isMissingNode() ? item : item.path("team");
            String id = TeamExternalIds.of(competition, t.path("id").asText(null));
            String displayName = t.path("displayName").asText(t.path("name").asText(null));
            if (displayName == null || displayName.isBlank() || isPlaceholderName(displayName)) continue;

            String spanishName = t.path(SportsDataProvider.LOCAL_NAME_FIELD).asText("");
            String localName = spanishName.isBlank() ? displayName : spanishName;
            String logo = t.path("logos").path(0).path("href").asText(t.path("logo").asText(null));

            Team team = id != null ? byExternalId(id, cache) : null;
            if (team == null) team = unidentified(cache, localName, displayName);
            if (team == null) team = Team.builder().name(localName).build();
            team.setNameEn(displayName);
            if (id != null) team.setExternalId(id);
            if (logo != null && !logo.isBlank()) team.setLogoUrl(logo);

            team = teamRepository.save(team);
            cache.put(id != null ? id : team.getName(), team);
            link(team, batch);
            imported++;
        }
        return imported;
    }

    /** Equipo conocido (actualizando su nombre en inglés e id externo) o el comodín "Por definir". */
    Team resolve(EspnEvent.Competitor competitor, Map<String, Team> cache, SyncBatch batch) {
        Team team = competitor != null ? findTeam(competitor, cache) : null;
        if (team == null && competitor != null && competitor.espnId().startsWith(TennisDataProvider.ID_PREFIX)
                && !isPlaceholderName(competitor.nameEn())) {
            // Un tenista que no estaba en el cuadro importado (previa, lucky loser) o de un cuadro aún sin
            // importar: el partido ya trae su nombre y su bandera.
            team = teamRepository.save(Team.builder().name(competitor.nameEn()).nameEn(competitor.nameEn())
                    .externalId(competitor.espnId())
                    .logoUrl(competitor.node().path("team").path("logo").asText(null))
                    .flagUrl(competitor.node().path("team").path("flag").asText(null)).build());
            cache.put(competitor.espnId(), team);
            batch.teamsUpdated++;
            link(team, batch);
            return team;
        }
        if (team == null && isNewClub(competitor, batch.competition)) {
            // Un ascendido: el calendario de la temporada nueva sale antes que su lista de equipos.
            String logo = competitor.node().path("team").path("logo").asText("");
            team = teamRepository.save(Team.builder().name(competitor.nameEn()).nameEn(competitor.nameEn())
                    .externalId(competitor.espnId()).logoUrl(logo.isBlank() ? null : logo).build());
            cache.put(competitor.espnId(), team);
            batch.teamsUpdated++;
        }
        if (team == null) return placeholderTeam(cache);

        boolean changed = false;
        if (!Objects.equals(team.getNameEn(), competitor.nameEn())) {
            team.setNameEn(competitor.nameEn());
            changed = true;
        }
        if (!Objects.equals(team.getExternalId(), competitor.espnId())) {
            team.setExternalId(competitor.espnId());
            changed = true;
        }
        if (competitor.espnId().startsWith(TennisDataProvider.ID_PREFIX)) {
            // La foto del tenista (o su bandera si no hay foto) y la bandera, sin pisarlas con vacío.
            String logo = competitor.node().path("team").path("logo").asText(null);
            String flag = competitor.node().path("team").path("flag").asText(null);
            if (logo != null && !logo.equals(team.getLogoUrl())) {
                team.setLogoUrl(logo);
                changed = true;
            }
            if (flag != null && !flag.equals(team.getFlagUrl())) {
                team.setFlagUrl(flag);
                changed = true;
            }
        }
        if (changed) {
            teamRepository.save(team);
            cache.put(competitor.espnId(), team);
            batch.teamsUpdated++;
        }
        link(team, batch);
        return team;
    }

    /**
     * Si es un club de verdad que aún no está en el catálogo. Los huecos por decidir («Ganador semifinal 1») llegan
     * como equipos sin actividad, y en un torneo con grupos los equipos salen de su sorteo.
     */
    private static boolean isNewClub(EspnEvent.Competitor competitor, Competition competition) {
        return competitor != null && competition != null && !competition.isGroupTournament()
                && FootballCatalog.of(competition.getExternalId()) != null
                && !isPlaceholderName(competitor.nameEn())
                && competitor.node().path("team").path("isActive").asBoolean(false);
    }

    /**
     * Equipo de un rival por su id externo. Un hueco del calendario («TBD») nunca es un equipo, lo numere como
     * lo numere el proveedor: se queda en el comodín, que no es de ningún proveedor.
     */
    private Team findTeam(EspnEvent.Competitor competitor, Map<String, Team> cache) {
        if (UfcDataProvider.isFighterId(competitor.espnId())) return fighter(competitor, cache);
        if (isPlaceholderName(competitor.nameEn())) return null;
        Team team = byExternalId(competitor.espnId(), cache);
        return team != null ? team : unidentified(cache, competitor.nameEn());
    }

    /**
     * Equipo con ese id externo. Un equipo de fútbol guardado antes de que su id llevara prefijo se reconoce
     * por el número a secas; quien lo pide le pone el id nuevo.
     */
    private Team byExternalId(String externalId, Map<String, Team> cache) {
        String legacy = TeamExternalIds.legacy(externalId);
        Team team = cached(externalId, cache);
        if (team == null) team = cached(legacy, cache);
        if (team == null) {
            // La caché puede ser de hace una hora: el equipo pudo importarse después.
            team = teamRepository.findByExternalId(externalId).orElse(null);
            if (team == null && legacy != null) team = teamRepository.findByExternalId(legacy).orElse(null);
            if (team != null) cache.put(externalId, team);
        }
        return team;
    }

    private static Team cached(String externalId, Map<String, Team> cache) {
        Team team = externalId == null ? null : cache.get(externalId);
        return team != null && externalId.equals(team.getExternalId()) ? team : null;
    }

    /**
     * Equipo que aún no tiene id externo (sembrado sin él) y se llama así: es la única vez que el nombre
     * identifica a un equipo, y deja de valer en cuanto recibe su id.
     */
    private static Team unidentified(Map<String, Team> cache, String... names) {
        for (String name : names) {
            Team team = name == null ? null : cache.get(name);
            if (team != null && team.getExternalId() == null && !Team.isPlaceholder(team)) return team;
        }
        return null;
    }

    private static boolean isPlaceholderName(String name) {
        return Team.PLACEHOLDER_NAME.equalsIgnoreCase(name) || Team.PLACEHOLDER_NAME_EN.equalsIgnoreCase(name);
    }

    /**
     * Liga el equipo a la competición de la pasada si aún no lo está: un equipo juega varias competiciones y
     * cada una sabe quién participa en ella. El grupo, si el torneo lo tiene, lo pone su sorteo.
     */
    private void link(Team team, SyncBatch batch) {
        Competition competition = batch.competition;
        if (competition == null || competition.getId() == null || team.getId() == null || Team.isPlaceholder(team)) {
            return;
        }
        if (batch.participants == null) {
            batch.participants = new HashSet<>(competitionTeamRepository.findTeamIdsByCompetitionId(competition.getId()));
        }
        if (batch.participants.add(team.getId())) competitionTeamRepository.link(competition.getId(), team.getId());
    }

    /**
     * Luchador de la UFC por su id de ESPN (dos luchadores pueden llamarse igual), dado de alta la primera
     * vez que aparece en una cartelera: no hay catálogo de luchadores que importar antes.
     */
    private Team fighter(EspnEvent.Competitor competitor, Map<String, Team> cache) {
        Team cached = cache.get(competitor.espnId());
        if (cached != null && competitor.espnId().equals(cached.getExternalId())) return cached;
        Team team = teamRepository.findByExternalId(competitor.espnId()).orElseGet(() -> {
            String logo = competitor.node().path("team").path("logo").asText(null);
            return teamRepository.save(Team.builder()
                    .name(competitor.nameEn())
                    .nameEn(competitor.nameEn())
                    .externalId(competitor.espnId())
                    .logoUrl(logo)
                    .build());
        });
        cache.put(competitor.espnId(), team);
        return team;
    }

    private Team placeholderTeam(Map<String, Team> cache) {
        Team cached = cache.get(Team.PLACEHOLDER_NAME);
        if (cached != null) return cached;
        Team placeholder = teamRepository.findCatalogByName(Team.PLACEHOLDER_NAME)
                .orElseGet(() -> teamRepository.save(Team.builder()
                        .name(Team.PLACEHOLDER_NAME)
                        .nameEn(Team.PLACEHOLDER_NAME_EN)
                        .winOdds(1.0)
                        .qualifyOdds(1.0)
                        .outrightOdds(1.0)
                        .build()));
        cache.put(Team.PLACEHOLDER_NAME, placeholder);
        cache.put(Team.PLACEHOLDER_NAME_EN, placeholder);
        return placeholder;
    }
}
