package app.porrapp.scoring;

import app.porrapp.exception.BusinessException;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import app.porrapp.model.Edition;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import lombok.AccessLevel;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.extern.slf4j.Slf4j;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Reglas de puntuación de una liga. Los valores por defecto son generales: sirven para cualquier
 * competición, y cada modo de juego usa solo sus reglas (un cuadro, las de grupos, eliminatorias y podio;
 * una liga por jornadas, las de cada partido…).
 */
@Slf4j
@Data
@Builder
@NoArgsConstructor
// Privado para que Jackson rellene con setters: las reglas que falten en un JSON conservan su valor por defecto.
@AllArgsConstructor(access = AccessLevel.PRIVATE)
@JsonIgnoreProperties(ignoreUnknown = true)
public class ScoringRuleSet {

    /** Puntos máximos que admite cada regla. */
    public static final int MAX_POINTS = 1000;

    /** Vidas máximas en superviviente. */
    public static final int MAX_SURVIVOR_LIVES = 10;

    private static final ObjectMapper MAPPER = new ObjectMapper();

    // Fase de grupos: son muchos aciertos (16 en una Eurocopa, 32 en un Mundial), así que cada uno vale poco
    @Builder.Default
    private int groupQualifierPoints = 5;
    @Builder.Default
    private int groupExactPositionPoints = 5;

    // Rondas eliminatorias: cada ronda vale más por acierto y todas pesan parecido en el total
    // (8 cruces de dieciseisavos a 10, 4 de cuartos a 20, 2 semifinales a 30)
    @Builder.Default
    private int roundOf32Points = 10;
    @Builder.Default
    private int roundOf16Points = 15;
    @Builder.Default
    private int quarterFinalPoints = 20;
    @Builder.Default
    private int semiFinalPoints = 30;
    // Podio: el campeón es el acierto que más vale, sin decidir la liga él solo
    @Builder.Default
    private int championPoints = 50;
    @Builder.Default
    private int runnerUpPoints = 30;
    @Builder.Default
    private int thirdPlacePoints = 20;
    @Builder.Default
    private int fourthPlacePoints = 10;

    // Goleador / Pichichi: un acierto suelto y con mucho azar, como el subcampeón
    @Builder.Default
    private int topScorerPoints = 30;

    // Puntuacion de partidos directos (1X2 y marcador exacto)
    @Builder.Default
    private int exactScorePoints = 5;
    @Builder.Default
    private int correctSignPoints = 3;
    @Builder.Default
    private int goalDiffBonusPoints = 1;
    /**
     * Fútbol: 1 si en cada partido se puede predecir el marcador, y entonces puntúan el resultado exacto y la
     * diferencia de goles; 0 si la liga se juega solo a 1X2.
     */
    @Builder.Default
    private int scorePrediction = 1;

    // Superviviente
    /** Puntos por cada jornada superada. */
    @Builder.Default
    private int survivorRoundPoints = 1;
    /** Fallos que aguanta cada participante: con 1, el primero lo elimina. */
    @Builder.Default
    private int survivorLives = 1;
    /** 1 si un empate de su equipo lo mantiene vivo (y cuenta como jornada superada); 0 si cuenta como fallo. */
    @Builder.Default
    private int survivorDrawSurvives = 0;

    // Fórmula 1, por Gran Premio
    /** Por cada piloto del podio en el puesto exacto. */
    @Builder.Default
    private int f1ExactPositionPoints = 10;
    /** Por cada piloto que sube al podio en otro puesto del podio. */
    @Builder.Default
    private int f1PodiumPoints = 4;
    @Builder.Default
    private int f1PolePoints = 5;
    @Builder.Default
    private int f1FastestLapPoints = 3;

    // Playoffs de la NBA, por serie: acertar quién la gana y, además, en cuántos partidos
    /** Por cada partido del play-in acertado. */
    @Builder.Default
    private int nbaPlayInPoints = 5;
    @Builder.Default
    private int nbaFirstRoundPoints = 10;
    @Builder.Default
    private int nbaConferenceSemifinalPoints = 20;
    @Builder.Default
    private int nbaConferenceFinalPoints = 30;
    @Builder.Default
    private int nbaFinalsPoints = 50;
    /** Extra por acertar también el resultado de la serie (4-0, 4-1…). */
    @Builder.Default
    private int nbaFirstRoundExactPoints = 5;
    @Builder.Default
    private int nbaConferenceSemifinalExactPoints = 10;
    @Builder.Default
    private int nbaConferenceFinalExactPoints = 15;
    @Builder.Default
    private int nbaFinalsExactPoints = 25;
    // Temporada completa: zonas en las que acaba cada equipo de la fase regular
    /** Por cada equipo que acaba en la zona predicha (octavos, playoff, eliminado…). */
    @Builder.Default
    private int standingsZonePoints = 2;

    // Peleas de MMA (UFC)
    /** Aciertas quién gana la pelea. */
    @Builder.Default
    private int fightWinnerPoints = 3;
    /** Se suma si además aciertas el método (KO/TKO, sumisión o decisión). */
    @Builder.Default
    private int fightMethodPoints = 2;
    /** Se suma si además aciertas el asalto de un KO/TKO o una sumisión. */
    @Builder.Default
    private int fightRoundPoints = 2;

    /** Reglas con las que nace una liga (salvo las de tenis): los valores por defecto de cada regla. */
    public static ScoringRuleSet defaults() {
        return ScoringRuleSet.builder().build();
    }

    /**
     * Valores con los que nacían las ligas antes de los generales: los del cuadro del Mundial 2026. Solo
     * completan las reglas guardadas de una liga a las que les falte alguna, para que siga puntuando igual. Sin
     * marcador: entonces todas se jugaban a 1X2.
     */
    private static ScoringRuleSet legacyDefaults() {
        return ScoringRuleSet.builder()
                .groupQualifierPoints(10).groupExactPositionPoints(10)
                .roundOf32Points(25).roundOf16Points(30).quarterFinalPoints(40).semiFinalPoints(60)
                .championPoints(200).runnerUpPoints(150).thirdPlacePoints(100).fourthPlacePoints(75)
                .topScorerPoints(200).scorePrediction(0)
                .build();
    }

    /**
     * Puntuación con la que nace una liga de tenis: el ganador de cada partido vale más en cada ronda
     * (octavos, cuartos, semifinales y final) y acertar los sets suma un extra.
     */
    public static ScoringRuleSet defaultTennis() {
        return ScoringRuleSet.builder()
                .roundOf16Points(10).quarterFinalPoints(15).semiFinalPoints(20).championPoints(30)
                .exactScorePoints(5)
                .build();
    }

    /**
     * Reglas guardadas en la edición. Una edición sin reglas (o sin alguna) es anterior a los valores
     * generales y conserva los que tenía; sin edición, las de por defecto.
     */
    public static ScoringRuleSet forEdition(Edition edition) {
        return edition != null ? fromJson(edition.getScoringRulesJson()) : defaults();
    }

    /** Aplica las modalidades activas sin alterar los valores configurados por el administrador. */
    public static ScoringRuleSet effectiveForEdition(Edition edition) {
        ScoringRuleSet rules = forEdition(edition);
        if (edition != null && !edition.isPichichi()) rules.setTopScorerPoints(0);
        return rules;
    }

    /**
     * Reglas guardadas de una liga. Toda liga nueva las guarda enteras; a las que les falte alguna (o
     * todas) son anteriores a los valores generales y se completan con los que tenían entonces.
     */
    public static ScoringRuleSet fromJson(String json) {
        if (json == null || json.isBlank()) {
            return legacyDefaults();
        }
        try {
            return MAPPER.readerForUpdating(legacyDefaults()).readValue(json);
        } catch (tools.jackson.core.JacksonException e) {
            // Puntuar con otras reglas sin avisar escondería el fallo: queda en el log.
            log.error("Reglas de puntuación ilegibles; se aplican las que tenía la liga al crearse: {}",
                    e.getMessage());
            return legacyDefaults();
        }
    }

    /**
     * Reglas que envía el administrador de una liga. Las que no vengan toman su valor por defecto, menos el
     * marcador: una web anterior, que aún no conoce esa regla, enseña la liga a 1X2 y no debe encenderla.
     *
     * @throws BusinessException si alguna no es un número entero entre 0 y {@link #MAX_POINTS}
     */
    public static ScoringRuleSet fromRequest(JsonNode body) {
        if (body == null || !body.isObject()) {
            throw BusinessException.badRequest("Faltan las reglas de puntuación.");
        }
        // Jackson convertiría 2.5 en 2: los decimales se rechazan antes de leer las reglas.
        for (String rule : defaults().asMap().keySet()) {
            JsonNode value = body.get(rule);
            if (value != null && !(value.isIntegralNumber() && value.canConvertToInt())) {
                throw BusinessException.badRequest(String.format(
                        "La regla %s tiene que ser un número entero entre 0 y %d.", rule, MAX_POINTS));
            }
        }
        ScoringRuleSet rules = MAPPER.treeToValue(body, ScoringRuleSet.class);
        if (!body.has("scorePrediction")) rules.setScorePrediction(0);
        rules.validate();
        return rules;
    }

    public String toJson() {
        try {
            return MAPPER.writeValueAsString(this);
        } catch (tools.jackson.core.JacksonException e) {
            // Guardar "{}" borraría las reglas de la liga sin que nadie lo note.
            throw new IllegalStateException("No se pudieron serializar las reglas de puntuación", e);
        }
    }

    /** Si las reglas de {@code seen} valen lo mismo que aquí. Las que no trae (web anterior) no cuentan. */
    public boolean matches(JsonNode seen) {
        return seen == null || asMap().entrySet().stream()
                .allMatch(rule -> !seen.has(rule.getKey()) || seen.get(rule.getKey()).asInt(-1) == rule.getValue());
    }

    /** Cada regla con su valor, con los mismos nombres que en el JSON. */
    public Map<String, Integer> asMap() {
        return MAPPER.convertValue(this, new TypeReference<LinkedHashMap<String, Integer>>() {});
    }

    /**
     * Comprueba que cada regla esté entre 0 y {@link #MAX_POINTS} puntos.
     *
     * @throws BusinessException con la primera regla fuera de rango
     */
    public void validate() {
        asMap().forEach((rule, points) -> {
            if (points < 0 || points > MAX_POINTS) {
                throw BusinessException.badRequest(String.format(
                        "La regla %s vale %d: tiene que estar entre 0 y %d puntos.", rule, points, MAX_POINTS));
            }
        });
        if (survivorLives < 1 || survivorLives > MAX_SURVIVOR_LIVES) {
            throw BusinessException.badRequest(String.format(
                    "En superviviente cada participante tiene entre 1 y %d vidas.", MAX_SURVIVOR_LIVES));
        }
        if (survivorDrawSurvives != 0 && survivorDrawSurvives != 1) {
            throw BusinessException.badRequest("La regla survivorDrawSurvives solo admite 0 o 1.");
        }
        if (scorePrediction != 0 && scorePrediction != 1) {
            throw BusinessException.badRequest("La regla scorePrediction solo admite 0 o 1.");
        }
    }
}
