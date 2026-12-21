package app.porrapp.model;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Forma de la fase regular de una competición: en qué zonas acaba cada puesto de su tabla (quién pasa directo,
 * quién juega la eliminatoria previa, quién cae o desciende) y cuántos partidos juega cada equipo. Cada
 * competición es una entrada de {@code seed/season-formats.json}, con una versión por cada cambio de formato:
 * vale la más reciente cuyo {@code from} no pasa del año en que empieza la temporada. El código no sabe de
 * ninguna competición en concreto.
 *
 * @param from                año de la primera temporada con este formato
 * @param games               partidos de la fase regular por equipo; 0 si la competición no se juega por fases
 *                            (una liga sin eliminatorias): entonces su tabla no se congela ni se predice
 * @param zones               zonas de la tabla, de arriba abajo, sin solaparse. Se aplican a cada tabla por
 *                            separado (cada grupo de la Libertadores, cada conferencia de la NBA)
 * @param knockoutCompetition competición que juega sus eliminatorias, si no son la misma (la temporada regular
 *                            de la NBA y sus playoffs); null si las juega ella misma o no tiene
 * @param seasonPool          se puede crear una liga de temporada completa ({@link PoolFormat#SEASON}): zonas de
 *                            la fase regular, jornadas y eliminatorias. Solo donde la app ya sabe jugar sus
 *                            eliminatorias ronda a ronda con los datos del proveedor
 */
public record SeasonFormat(int from, int games, List<Zone> zones, String knockoutCompetition, Boolean seasonPool) {

    static final String REGISTRY = "/seed/season-formats.json";

    /** Tono de una zona en la tabla: arriba (pasa), en medio (previa, play-in) o abajo (cae, desciende). */
    public enum Tone { top, middle, bottom }

    /**
     * Zona de la tabla.
     *
     * @param key   identificador estable, el que se guarda en las predicciones y en la tabla congelada
     * @param label nombre visible
     * @param from  primer puesto; un puesto negativo cuenta desde el final (-3: antepenúltimo)
     * @param to    último puesto
     */
    public record Zone(String key, String label, int from, int to, Tone tone) {
        /** Primer puesto real en una tabla de {@code size} equipos. */
        int first(int size) {
            return position(from, size);
        }

        /** Último puesto real en una tabla de {@code size} equipos. */
        int last(int size) {
            return position(to, size);
        }

        private static int position(int value, int size) {
            return value < 0 ? size + 1 + value : value;
        }
    }

    private static final Map<String, List<SeasonFormat>> REGISTERED = load();

    public SeasonFormat {
        zones = zones == null ? List.of() : List.copyOf(zones);
        seasonPool = Boolean.TRUE.equals(seasonPool);
    }

    /** Admite ligas de temporada completa: se juega por fases y lo marca su formato. */
    public boolean allowsSeasonPool() {
        return phased() && Boolean.TRUE.equals(seasonPool);
    }

    /**
     * Zonas que el usuario reparte al predecir la tabla: todas menos la última, que se deduce sola (los que no
     * están en ninguna otra). Con un tamaño de tabla, sus plazas son las de cada zona.
     */
    public List<Zone> pickedZones() {
        return zones.isEmpty() ? List.of() : zones.subList(0, zones.size() - 1);
    }

    /** Última zona, la que se deduce al predecir la tabla. */
    public Zone lastZone() {
        return zones.isEmpty() ? null : zones.get(zones.size() - 1);
    }

    /** Plazas de la zona en una tabla de {@code size} equipos. */
    public static int places(Zone zone, int size) {
        return Math.max(0, zone.last(size) - zone.first(size) + 1);
    }

    private static Map<String, List<SeasonFormat>> load() {
        try (InputStream in = SeasonFormat.class.getResourceAsStream(REGISTRY)) {
            Map<String, List<SeasonFormat>> formats = JsonMapper.builder().build()
                    .readValue(in, new TypeReference<Map<String, List<SeasonFormat>>>() {
                    });
            return formats.entrySet().stream().collect(Collectors.toUnmodifiableMap(Map.Entry::getKey, entry -> {
                List<SeasonFormat> versions = entry.getValue().stream()
                        .sorted(Comparator.comparingInt(SeasonFormat::from)).toList();
                versions.forEach(version -> version.check(entry.getKey()));
                return versions;
            }));
        } catch (IOException e) {
            throw new IllegalStateException("No se pudo leer " + REGISTRY, e);
        }
    }

    /** Un formato mal escrito se detecta al arrancar, no al pintar una tabla o puntuar una predicción. */
    void check(String externalId) {
        if (zones.isEmpty()) throw new IllegalStateException(externalId + " " + from + ": sin zonas");
        if (games < 0) throw new IllegalStateException(externalId + " " + from + ": partidos negativos");
        Set<String> keys = zones.stream().map(Zone::key).collect(Collectors.toSet());
        if (keys.size() != zones.size() || keys.contains(null)) {
            throw new IllegalStateException(externalId + " " + from + ": zonas sin clave o con la clave repetida");
        }
        for (Zone zone : zones) {
            if (zone.from() == 0 || zone.to() == 0 || zone.tone() == null || zone.label() == null) {
                throw new IllegalStateException(externalId + " " + from + ": zona " + zone.key() + " incompleta");
            }
        }
        // Con una tabla grande, ninguna zona puede empezar después de acabar ni pisar a la anterior.
        int size = 100;
        int previousLast = 0;
        for (Zone zone : zones) {
            if (zone.first(size) > zone.last(size) || zone.first(size) <= previousLast) {
                throw new IllegalStateException(externalId + " " + from + ": la zona " + zone.key()
                        + " está desordenada o pisa a la anterior");
            }
            previousLast = zone.last(size);
        }
    }

    /**
     * Formato vigente de la competición en su temporada, o {@code null} si no tiene. Una competición sin
     * temporada anotada usa el formato más reciente.
     */
    public static SeasonFormat of(Competition competition) {
        if (competition == null || competition.getOwnerLeague() != null || competition.getExternalId() == null) {
            return null;
        }
        return of(competition.getExternalId(), competition.seasonStartYear());
    }

    /** Formato de la competición con ese id externo en la temporada que empieza en {@code year}. */
    public static SeasonFormat of(String externalId, Integer year) {
        List<SeasonFormat> versions = externalId == null ? null : REGISTERED.get(externalId.toLowerCase());
        if (versions == null || versions.isEmpty()) return null;
        if (year == null) return versions.get(versions.size() - 1);
        SeasonFormat current = versions.get(0);
        for (SeasonFormat version : versions) {
            if (version.from() <= year) current = version;
        }
        return current;
    }

    /** Competiciones con alguna temporada que se juega por fases ({@link #phased()}). */
    public static Set<String> phasedExternalIds() {
        return REGISTERED.entrySet().stream()
                .filter(entry -> entry.getValue().stream().anyMatch(SeasonFormat::phased))
                .map(Map.Entry::getKey)
                .collect(Collectors.toUnmodifiableSet());
    }

    /** Se juega por fases: su fase regular termina y su tabla final se puede congelar y predecir. */
    public boolean phased() {
        return games > 0;
    }

    /** Zona del puesto {@code rank} en una tabla de {@code size} equipos, o {@code null} si no cae en ninguna. */
    public Zone zoneOf(int rank, int size) {
        if (rank <= 0 || size <= 0) return null;
        for (Zone zone : zones) {
            if (rank >= zone.first(size) && rank <= zone.last(size)) return zone;
        }
        return null;
    }
}
