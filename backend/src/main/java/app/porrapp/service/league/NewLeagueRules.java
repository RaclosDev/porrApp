package app.porrapp.service.league;

import app.porrapp.exception.BusinessException;
import app.porrapp.model.Competition;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.PredictionLockMode;
import app.porrapp.model.SeasonFormat;
import app.porrapp.model.SeasonPhase;
import app.porrapp.model.Sport;
import app.porrapp.repository.MatchRepository;
import app.porrapp.service.prediction.PredictableBracket;
import app.porrapp.sports.EspnNbaDataProvider;

import java.time.Instant;
import java.util.EnumSet;
import java.util.Set;

/** Qué porras se pueden crear: formatos que admite cada competición y cómo se cierran. */
final class NewLeagueRules {

    private NewLeagueRules() {
    }

    /** Lo que se puede comprobar sin mirar la competición: una elegida o una nueva, y un formato que le valga. */
    static void requireValid(NewLeague request) {
        PoolFormat format = request.poolFormat();
        if (request.isCustom() == (request.competitionId() != null)) {
            throw BusinessException.badRequest("Elige una competición existente o indica una nueva");
        }
        if (format == null) {
            throw BusinessException.badRequest("Elige el formato de la porra");
        }
        if (!request.isCustom()) return;
        if (request.customCompetitionName().trim().length() > 100) {
            throw BusinessException.badRequest("La competición personalizada requiere un formato y un nombre de hasta 100 caracteres");
        }
        switch (format) {
            case GRAND_PRIX -> throw BusinessException.badRequest("El modo Gran Premio necesita la Fórmula 1 oficial");
            case SEASON -> throw BusinessException.badRequest("La temporada completa necesita una competición oficial");
            // Sin resultados automáticos nadie sabría cuándo queda eliminado cada uno.
            case SURVIVOR -> throw BusinessException.badRequest("El modo superviviente necesita una competición oficial");
            default -> { }
        }
    }

    /** Fases pedidas para una temporada completa; ninguna en los demás formatos. */
    static Set<SeasonPhase> seasonPhases(NewLeague request) {
        Set<SeasonPhase> phases = request.seasonPhases();
        if (request.poolFormat() != PoolFormat.SEASON || phases == null) return EnumSet.noneOf(SeasonPhase.class);
        if (phases.isEmpty()) throw BusinessException.badRequest("Elige al menos una fase de la temporada");
        return EnumSet.copyOf(phases);
    }

    /** La competición oficial existe para todos, se puede seguir, admite el formato y no ha empezado. */
    static void requirePlayable(Competition competition, PoolFormat format, Set<SeasonPhase> phases,
                                MatchRepository matches) {
        if (competition.getOwnerLeague() != null) {
            throw BusinessException.forbidden("Esta competición pertenece a otra liga");
        }
        if (competition.isArchived()) {
            throw BusinessException.badRequest("Esa temporada ya ha terminado: vuelve a elegir la competición");
        }
        // Sin proveedor de datos la liga se quedaría sin equipos ni partidos.
        if (competition.getExternalId() == null || competition.getExternalId().isBlank()) {
            throw BusinessException.badRequest("Esta competición no se puede seguir: elige otra");
        }
        requireFormat(competition, format);
        if (format == PoolFormat.SEASON) requireSeason(competition, phases, matches);
        // Con el cuadro ya empezado nadie podría enviar su predicción: la liga nacería muerta.
        Instant closes = PredictableBracket.predictionsCloseAt(competition, format,
                matches.findByCompetitionId(competition.getId()));
        if (closes != null && !closes.isAfter(Instant.now())) {
            throw BusinessException.badRequest(format == PoolFormat.KNOCKOUTS_ONLY
                    ? "Las eliminatorias de esta competición ya han empezado: elige Por jornadas"
                    : "Esta competición ya ha empezado: el cuadro completo ya no admite predicciones");
        }
    }

    private static void requireFormat(Competition competition, PoolFormat format) {
        if (Sport.isMma(competition) && format != PoolFormat.MATCH_DAY) {
            throw BusinessException.badRequest("La UFC se juega velada a velada: elige Por veladas");
        }
        if (competition.isFormulaOne() != (format == PoolFormat.GRAND_PRIX)) {
            throw BusinessException.badRequest(competition.isFormulaOne()
                    ? "La Fórmula 1 se juega Gran Premio a Gran Premio"
                    : "El modo Gran Premio es solo para la Fórmula 1");
        }
        // Los playoffs de la NBA se pronostican serie a serie; los partidos, en la temporada regular.
        if (competition.playsSeries() && format != PoolFormat.KNOCKOUTS_ONLY) {
            throw BusinessException.badRequest("De los playoffs de la NBA se pronostica serie a serie: elige el modo Playoffs."
                    + " Para predecir partidos, elige NBA · Temporada regular");
        }
        if (competition.drawsKnockoutRounds() && format == PoolFormat.FULL_BRACKET) {
            throw BusinessException.badRequest("Los cruces de esta competición se sortean ronda a ronda: elige Solo eliminatorias");
        }
        // La temporada regular de la NBA no tiene cuadro: se juega partido a partido.
        if (EspnNbaDataProvider.isRegularSeason(competition.getExternalId()) && !PoolFormat.isMatchBased(format)) {
            throw BusinessException.badRequest("La temporada regular de la NBA se juega partido a partido: elige Por semanas o Superviviente");
        }
        // Una liga regular (LaLiga, Premier, NFL…) no tiene cuadro: el asistente ya no lo ofrece.
        if ("LEAGUE".equalsIgnoreCase(competition.getFormatType()) && !competition.isGroupTournament()
                && !competition.drawsKnockoutRounds() && !PoolFormat.isMatchBased(format)
                && format != PoolFormat.GRAND_PRIX && format != PoolFormat.SEASON) {
            throw BusinessException.badRequest("Esta competición se juega por jornadas: no tiene cuadro que rellenar");
        }
        if (Sport.isTennis(competition) && format != PoolFormat.MATCH_DAY) {
            throw BusinessException.badRequest("Los torneos de tenis se juegan partido a partido");
        }
    }

    /**
     * Una temporada completa necesita una competición con formato de temporada que la admita y, para predecir
     * la clasificación, que su fase regular no haya empezado; para las eliminatorias, que se sorteen ronda a ronda.
     */
    private static void requireSeason(Competition competition, Set<SeasonPhase> phases, MatchRepository matches) {
        SeasonFormat format = SeasonFormat.of(competition);
        if (format == null || !format.allowsSeasonPool()) {
            throw BusinessException.badRequest("Esta competición no se puede jugar como temporada completa");
        }
        if (phases.isEmpty()) throw BusinessException.badRequest("Elige al menos una fase de la temporada");
        if (phases.contains(SeasonPhase.KNOCKOUTS) && !competition.drawsKnockoutRounds()) {
            throw BusinessException.badRequest("Las eliminatorias de esta competición aún no se pueden predecir");
        }
        Instant firstRegular = matches.findFirstRegularPhaseDate(competition.getId());
        if (phases.contains(SeasonPhase.STANDINGS) && firstRegular != null && !firstRegular.isAfter(Instant.now())) {
            throw BusinessException.badRequest("La competición ya ha empezado: la clasificación ya no se puede predecir");
        }
    }

    /** Cierre con el que nace la porra; {@code lockDate} es la fecha fija que le tocaría, si la tiene. */
    static PredictionLockMode lockMode(Competition competition, PoolFormat format, Instant lockDate) {
        // Una temporada completa se cierra por partes: cada ronda, cada jornada y las zonas.
        if (format == PoolFormat.SEASON) return PredictionLockMode.PER_ROUND;
        // En la NBA cada serie se cierra al empezar su primer partido, y cada Gran Premio de Fórmula 1 al
        // empezar su clasificación (la fecha de su fila de matches).
        if (competition.playsSeries() || format == PoolFormat.GRAND_PRIX) return PredictionLockMode.PER_MATCH;
        if (PoolFormat.isMatchBased(format)) return PredictionLockMode.FIXED_DATE;
        // Unas eliminatorias sorteadas ronda a ronda no pueden cerrarse de una vez.
        if (competition.drawsKnockoutRounds()) return PredictionLockMode.PER_ROUND;
        // Un cuadro sin fecha de cierre conocida se cierra al empezar su primer partido, como propone el
        // asistente: en una fecha fija sin fecha no se cerraría nunca.
        return lockDate != null ? PredictionLockMode.FIXED_DATE : PredictionLockMode.FIRST_MATCH;
    }
}
