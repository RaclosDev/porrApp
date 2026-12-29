package app.porrapp.dto;

import lombok.Data;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Stream;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class PredictionDataDTO {
    /** Absent/1 preserves historical brackets; 2 follows the FIFA 2026 draw topology. */
    private Integer topologyVersion;
    
    @NotBlank(message = "El nombre de usuario o porra es obligatorio")
    private String user;
    
    // "bet" se mantiene para leer pronósticos guardados antes del renombrado a "prediction".
    @JsonAlias({"bet", "predictionName", "name"})
    private String prediction;
    
    private Map<String, List<String>> groups;
    
    private List<String> thirds;

    /**
     * Temporada completa: en qué zona acaba cada equipo de la fase regular, por tabla (su {@code tableKey}) y
     * zona ({@code SeasonFormat.Zone#key}), con los ids de equipo del catálogo. La última zona no va: son los que
     * no están en ninguna otra. El orden dentro de cada zona se guarda, pero aún no puntúa.
     */
    private Map<String, Map<String, List<Long>>> standings;

    /** Ganadores por ronda de una competición personalizada, en el orden de sus cruces. */
    private List<List<String>> customRounds;

    /**
     * En los playoffs de la NBA, en cuántos partidos se gana cada serie (4 a 7), alineado con
     * {@link #customRounds}; null donde no se ha elegido.
     */
    private List<List<Integer>> customSeriesGames;

    @JsonProperty("r32")
    @JsonAlias({"r1", "r32", "r_32"})
    private List<List<String>> r32;
    
    @NotNull(message = "Faltan predicciones de la fase eliminatoria")
    private List<List<String>> r16;
    
    private List<List<String>> qf;
    private List<List<String>> sf;
    
    @JsonProperty("final")
    @JsonAlias({"finalMatch", "final_match", "final"})
    private List<String> finalMatch; 
    
    private String champion;
    private String thirdPlaceWinner;

    @JsonProperty("thirdPlaceMatch")
    @JsonAlias({"thirdPlaceMatch", "third_place_match", "thirdMatch", "third"})
    private List<String> thirdPlaceMatch;
    private String scorer;

    /** Cuándo se eligió (milisegundos, hora del servidor), si se envía más tarde. Solo de entrada: no se guarda aquí. */
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private Long chosenAt;

    /**
     * Lo que el dispositivo creía guardado al enviar. El cruce, grupo o equipo que no ha tocado y que otro
     * dispositivo cambió mientras tanto se queda como está. Solo de entrada.
     */
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private List<List<String>> knownRounds;
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private List<List<Integer>> knownSeriesGames;
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private Map<String, List<String>> knownGroups;
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private Map<String, Map<String, List<Long>>> knownStandings;

    /**
     * Guardados ({@code chosenAt} de la respuesta) sobre los que se editó un cuadro que se guarda entero, con los
     * intentos propios sin respuesta. Si el actual no está, se rechaza (409). Sin ellos (una copia antigua) no se mira.
     */
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private List<Long> knownSaves;

    /**
     * Lo que falta respecto a {@link #knownRounds} se ha quitado a propósito. Las webs de antes del 29-12-2026 no lo
     * envían y podían mandar un cruce suelto sin haber cargado los demás. Solo de entrada.
     */
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private Boolean removalsMeant;

    /** Id en el proveedor del pichichi, si se eligió de la lista de jugadores; null si se escribió a mano. */
    private String scorerPlayerId;

    @JsonProperty("final")
    public List<String> getFinalMatch() {
        return finalMatch;
    }

    @JsonProperty("final")
    @JsonAlias({"finalMatch", "final_match", "final"})
    public void setFinalMatch(List<String> finalMatch) {
        this.finalMatch = finalMatch;
    }

    @JsonProperty("r32")
    public List<List<String>> getR32() {
        return r32;
    }

    @JsonProperty("r32")
    @JsonAlias({"r1", "r32", "r_32"})
    public void setR32(List<List<String>> r32) {
        this.r32 = r32;
    }

    @JsonProperty("r1")
    public List<List<String>> getR1() {
        return r32;
    }

    @JsonProperty("r1")
    public void setR1(List<List<String>> r1) {
        if (this.r32 == null) {
            this.r32 = r1;
        }
    }

    @com.fasterxml.jackson.annotation.JsonIgnore
    public List<String> getFlatR16() {
        return flatten(r16);
    }
    
    @com.fasterxml.jackson.annotation.JsonIgnore
    public List<String> getFlatQf() {
        return flatten(qf);
    }
    
    @com.fasterxml.jackson.annotation.JsonIgnore
    public List<String> getFlatSf() {
        return flatten(sf);
    }
    
    /** Trae una ronda, un grupo o una zona a {@code null} en vez de vacíos: la web nunca lo envía. */
    public boolean hasNullParts() {
        return Stream.<List<? extends List<?>>>of(orEmpty(customRounds), orEmpty(customSeriesGames), orEmpty(r32),
                        orEmpty(r16), orEmpty(qf), orEmpty(sf)).anyMatch(rounds -> rounds.stream().anyMatch(Objects::isNull))
                || groups != null && groups.values().stream().anyMatch(Objects::isNull)
                || standings != null && standings.values().stream().anyMatch(zones -> zones == null
                        || zones.values().stream().anyMatch(teams -> teams == null || teams.stream().anyMatch(Objects::isNull)));
    }

    /** Deja vacío lo que {@link #hasNullParts} encuentra a null, para leer lo que se guardó así. */
    public void fillNullParts() {
        if (!hasNullParts()) return;
        customRounds = filled(customRounds);
        customSeriesGames = filled(customSeriesGames);
        r32 = filled(r32);
        r16 = filled(r16);
        qf = filled(qf);
        sf = filled(sf);
        if (groups != null) {
            groups = new LinkedHashMap<>(groups);
            groups.values().removeIf(Objects::isNull);
        }
        if (standings != null) {
            Map<String, Map<String, List<Long>>> tables = new LinkedHashMap<>();
            standings.forEach((table, zones) -> {
                Map<String, List<Long>> kept = new LinkedHashMap<>();
                if (zones != null) zones.forEach((zone, teams) -> kept.put(zone, teams == null ? new ArrayList<>()
                        : new ArrayList<>(teams.stream().filter(Objects::nonNull).toList())));
                tables.put(table, kept);
            });
            standings = tables;
        }
    }

    private static <T> List<List<T>> orEmpty(List<List<T>> rounds) {
        return rounds == null ? List.of() : rounds;
    }

    private static <T> List<List<T>> filled(List<List<T>> rounds) {
        if (rounds == null) return null;
        List<List<T>> copy = new ArrayList<>();
        rounds.forEach(row -> copy.add(row == null ? new ArrayList<>() : row));
        return copy;
    }

    private List<String> flatten(List<List<String>> nested) {
        if (nested == null) return java.util.Collections.emptyList();
        return nested.stream().flatMap(List::stream).filter(java.util.Objects::nonNull).collect(java.util.stream.Collectors.toList());
    }
}
