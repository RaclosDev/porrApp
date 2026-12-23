package app.porrapp.service.prediction;

import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.model.Edition;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.PredictionRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;

/**
 * Pone al día los puntos guardados de los cuadros propios que se calcularon antes de sumar «Pasa de grupo» y
 * «Subcampeón». Compara lo guardado con el cálculo de ahora y, donde no cuadra, invalida la edición: los puntos
 * los vuelve a escribir la clasificación en su siguiente consulta, como tras cualquier resultado. Donde ya cuadra
 * no hace nada, así que puede repetirse.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class OwnBracketScoreRefresh {
    private static final List<PoolFormat> FORMATS = List.of(PoolFormat.FULL_BRACKET, PoolFormat.KNOCKOUTS_ONLY);

    private final EditionRepository editions;
    private final PredictionRepository predictions;
    private final CustomBracketScoringService scoring;
    private final ScoreInvalidationService invalidation;
    private final TransactionTemplate transactions;

    @EventListener(ApplicationReadyEvent.class)
    public void onStart() {
        refresh();
    }

    /**
     * Cada liga va en su propia transacción: una que falle, aunque sea por la base de datos, ni impide arrancar ni
     * deja sin poner al día las demás, y ninguna se queda bloqueada mientras se repasan todas.
     */
    int refresh() {
        List<Long> ids;
        try {
            ids = transactions.execute(status -> editions.findByPoolFormatIn(FORMATS).stream()
                    .filter(edition -> PredictableBracket.applies(edition) && !DrawnKnockout.applies(edition))
                    .map(Edition::getId).toList());
        } catch (RuntimeException e) {
            log.warn("No se pudieron repasar los puntos de los cuadros propios", e);
            return 0;
        }
        int refreshed = 0;
        for (Long id : ids) {
            try {
                if (Boolean.TRUE.equals(transactions.execute(status -> refresh(id)))) refreshed++;
            } catch (RuntimeException e) {
                log.warn("No se pudieron poner al día los puntos de la edición {}", id, e);
            }
        }
        if (refreshed > 0) log.info("Puntos de cuadro propio pendientes de recalcular en {} ligas", refreshed);
        return refreshed;
    }

    private boolean refresh(Long editionId) {
        boolean stale = predictions.findByEditionId(editionId).stream()
                .filter(prediction -> prediction.getScoreCalculatedAt() != null && prediction.getBracketData() != null)
                .anyMatch(this::differs);
        if (stale) invalidation.invalidateEdition(editionId);
        return stale;
    }

    private boolean differs(Prediction prediction) {
        ParticipantScoreDTO now = scoring.score(prediction);
        return now.getR1() != points(prediction.getR1Points()) || now.getR32() != points(prediction.getR32Points());
    }

    private static int points(Integer stored) {
        return stored == null ? 0 : stored;
    }
}
