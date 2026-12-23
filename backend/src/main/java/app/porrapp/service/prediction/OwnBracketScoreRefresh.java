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
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.concurrent.TimeUnit;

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

    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void onStart() {
        refresh();
    }

    /** Una vez más cuando la versión anterior ya se ha apagado: hasta entonces puede guardar puntos con su cálculo. */
    @Scheduled(initialDelay = 10, timeUnit = TimeUnit.MINUTES)
    @Transactional
    public void afterDeploy() {
        refresh();
    }

    int refresh() {
        int refreshed = 0;
        for (Edition edition : editions.findByPoolFormatIn(FORMATS)) {
            if (!PredictableBracket.applies(edition) || DrawnKnockout.applies(edition)) continue;
            if (!stale(edition)) continue;
            invalidation.invalidateEdition(edition.getId());
            refreshed++;
        }
        if (refreshed > 0) log.info("Puntos de cuadro propio pendientes de recalcular en {} ligas", refreshed);
        return refreshed;
    }

    /** Un cuadro que no se pueda puntuar no impide arrancar ni poner al día el resto. */
    private boolean stale(Edition edition) {
        try {
            return predictions.findByEditionId(edition.getId()).stream()
                    .filter(prediction -> prediction.getScoreCalculatedAt() != null && prediction.getBracketData() != null)
                    .anyMatch(this::differs);
        } catch (RuntimeException e) {
            log.warn("No se pudieron comprobar los puntos de la edición {}", edition.getId(), e);
            return false;
        }
    }

    private boolean differs(Prediction prediction) {
        ParticipantScoreDTO now = scoring.score(prediction);
        return now.getR1() != points(prediction.getR1Points()) || now.getR32() != points(prediction.getR32Points());
    }

    private static int points(Integer stored) {
        return stored == null ? 0 : stored;
    }
}
