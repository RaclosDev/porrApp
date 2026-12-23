package app.porrapp.service.prediction;

import app.porrapp.dto.ParticipantScoreDTO;
import app.porrapp.dto.PredictionDataDTO;
import app.porrapp.model.Competition;
import app.porrapp.model.Edition;
import app.porrapp.model.League;
import app.porrapp.model.PoolFormat;
import app.porrapp.model.Prediction;
import app.porrapp.repository.EditionRepository;
import app.porrapp.repository.PredictionRepository;
import org.junit.jupiter.api.Test;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OwnBracketScoreRefreshTest {
    private final EditionRepository editions = mock(EditionRepository.class);
    private final PredictionRepository predictions = mock(PredictionRepository.class);
    private final CustomBracketScoringService scoring = mock(CustomBracketScoringService.class);
    private final ScoreInvalidationService invalidation = mock(ScoreInvalidationService.class);
    private final OwnBracketScoreRefresh refresh = new OwnBracketScoreRefresh(editions, predictions, scoring,
            invalidation, new TransactionTemplate(mock(PlatformTransactionManager.class)));

    private static Edition edition(long id) {
        return Edition.builder().id(id).poolFormat(PoolFormat.FULL_BRACKET).competition(Competition.builder().id(id)
                .ownerLeague(League.builder().id(id).build()).build()).build();
    }

    @Test
    void aLeagueThatFailsNeitherStopsTheRestNorTheStart() {
        Edition second = edition(2L);
        Prediction saved = Prediction.builder().edition(second).bracketData(new PredictionDataDTO())
                .scoreCalculatedAt(Instant.EPOCH).r1Points(5).r32Points(0).build();
        when(editions.findByPoolFormatIn(any())).thenReturn(List.of(edition(1L), second));
        when(predictions.findByEditionId(1L)).thenThrow(new CannotAcquireLockException("interbloqueo"));
        when(predictions.findByEditionId(2L)).thenReturn(List.of(saved));
        when(scoring.score(saved)).thenReturn(ParticipantScoreDTO.builder().r1(15).build());

        assertEquals(1, refresh.refresh());
        verify(invalidation).invalidateEdition(2L);
        verify(invalidation, never()).invalidateEdition(1L);
    }

    @Test
    void theAppStartsEvenIfTheLeaguesCannotBeListed() {
        when(editions.findByPoolFormatIn(any())).thenThrow(new CannotAcquireLockException("sin base de datos"));
        assertDoesNotThrow(refresh::onStart);
    }
}
