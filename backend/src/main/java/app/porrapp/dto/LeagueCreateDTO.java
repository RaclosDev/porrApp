package app.porrapp.dto;

import app.porrapp.model.League;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.scoring.ScoringRuleSet;
import app.porrapp.service.league.LeagueSetup;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.annotation.JsonDeserialize;

import java.time.Instant;

@Data
public class LeagueCreateDTO {

    /** Nombre visible del grupo. Ej: "Los Amigos del Barrio" */
    @NotBlank(message = "El nombre de la liga es obligatorio")
    @Size(max = League.NAME_MAX, message = "El nombre de la liga es demasiado largo")
    private String name;

    /** ID de la competición (Mundial, Eurocopa) a la que está vinculado el grupo. */
    private Long competitionId;

    /** Nombre de una competición manual exclusiva de esta liga. */
    private String customCompetitionName;

    /** Deporte de la competición manual (FOOTBALL, BASKETBALL...). Sin indicarlo se juega con empate. */
    private String customSport;

    /** Formato o modalidad de la porra (FULL_BRACKET, KNOCKOUTS_ONLY, MATCH_DAY). */
    @NotBlank(message = "El formato de la porra es obligatorio")
    private String poolFormat;

    /** Indica si el grupo tendrá premio o clasificación específica para el Pichichi. */
    private Boolean pichichi;

    /**
     * Temporada completa (poolFormat SEASON): fases que juega la liga, entre STANDINGS (zonas de la fase
     * regular), MATCHDAYS (sus jornadas) y KNOCKOUTS (quién pasa cada eliminatoria). Se ignora en otros formatos.
     */
    private java.util.List<String> seasonPhases;

    // Ajustes opcionales: sin ellos la liga se crea con los valores por defecto, como siempre.

    /** Normas de la liga (texto libre). */
    @Size(max = 8000, message = "Las reglas son demasiado largas")
    private String rules;

    /** Si la liga tiene cuota de inscripción. */
    private Boolean entryFee;

    /** Cuota por jornada, en céntimos, si se paga por jornadas: cada uno lleva su saldo. */
    @jakarta.validation.constraints.Min(value = 1, message = "La cuota tiene que ser mayor que 0")
    @jakarta.validation.constraints.Max(value = 1_000_000, message = "La cuota es demasiado alta")
    private Integer roundFeeCents;

    /** Puntuación con los mismos campos que {@code PUT /api/groups/{id}/scoring}. */
    private JsonNode scoring;

    /** Cómo se cierran las predicciones, como en {@code PUT /api/groups/{id}/competition/lock}. */
    private PredictionLockMode lockMode;

    /** Margen en minutos antes del partido en los cierres que dependen de los partidos. */
    private Integer lockOffsetMinutes;

    /** Fecha de cierre (sin desfase, en hora de Madrid), solo con {@code lockMode = FIXED_DATE}. */
    @JsonDeserialize(using = MadridDateTimeDeserializer.class)
    private Instant lockDate;

    /** Zona horaria de quien la crea («America/Mexico_City»): en ella van los días y las semanas de la liga. */
    @Size(max = 60)
    private String timeZone;

    /** Partidos que entran en una liga por jornadas, como en {@code PUT .../competition/match-selection}. */
    @jakarta.validation.Valid
    private MatchSelectionRequest matchSelection;

    /** Ajustes que acompañan a la creación. */
    public LeagueSetup toSetup() {
        return new LeagueSetup(rules, entryFee,
                scoring == null || scoring.isNull() ? null : ScoringRuleSet.fromRequest(scoring),
                lockMode, lockOffsetMinutes, lockDate, matchSelection, roundFeeCents);
    }
}
