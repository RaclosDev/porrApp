package app.porrapp.repository;

import app.porrapp.model.MatchPrediction;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Collection;
import java.util.List;

/**
 * Repositorio Spring Data JPA para pronósticos de partidos directos (MatchPrediction).
 * <p>
 * El partido de un pronóstico es perezoso: las lecturas sin «WithMatch» solo sirven para su id o dentro
 * de una transacción; las que lo traen, traen también sus equipos.
 */
@Repository
public interface MatchPredictionRepository extends JpaRepository<MatchPrediction, Long>, MatchPredictionInserts {

    List<MatchPrediction> findByPredictionId(Long predictionId);

    List<MatchPrediction> findByPredictionIdAndMatchIdIn(Long predictionId, Collection<Long> matchIds);

    /** Los pronósticos por partido de varias porras en una sola consulta, con el partido y sus equipos. */
    @Query("SELECT mp FROM MatchPrediction mp JOIN FETCH mp.match m"
            + " LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam"
            + " WHERE mp.prediction.id IN :predictionIds")
    List<MatchPrediction> findWithMatchByPredictionIdIn(@Param("predictionIds") Collection<Long> predictionIds);

    /**
     * Los pronósticos de una edición agrupados por partido y por lo que se ha pronosticado (marcador, signo y método),
     * con cuántos hay de cada. Son las estadísticas de la jornada sin cargar una fila por pronóstico.
     */
    @Query("SELECT new app.porrapp.repository.PickTally(mp.match.id, mp.homeScore, mp.awayScore, mp.predictionSign,"
            + " mp.predictedMethod, COUNT(mp)) FROM MatchPrediction mp WHERE mp.prediction.edition.id = :editionId"
            + " GROUP BY mp.match.id, mp.homeScore, mp.awayScore, mp.predictionSign, mp.predictedMethod")
    List<PickTally> tallyByEditionId(@Param("editionId") Long editionId);

    /** Los pronósticos de una edición para unos partidos, con su partido (y sus equipos) y su autor. */
    @Query("SELECT mp FROM MatchPrediction mp JOIN FETCH mp.match m"
            + " LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam JOIN FETCH mp.prediction p"
            + " JOIN FETCH p.user WHERE p.edition.id = :editionId AND m.id IN :matchIds")
    List<MatchPrediction> findWithUserByEditionIdAndMatchIds(@Param("editionId") Long editionId,
                                                             @Param("matchIds") Collection<Long> matchIds);

    /** Los pronósticos por partido de una liga, con su partido. */
    @EntityGraph(attributePaths = "match")
    List<MatchPrediction> findByPredictionEditionLeagueId(Long leagueId);

    /**
     * Los pronósticos de una liga que han dado puntos, sin cargar el resto: en una temporada la mayoría aún no
     * se han jugado o no aciertan.
     */
    @Query("SELECT new app.porrapp.repository.ScoredPick(mp.prediction.id, m, mp.pointsAwarded)"
            + " FROM MatchPrediction mp JOIN mp.match m"
            + " WHERE mp.prediction.edition.league.id = :leagueId AND mp.pointsAwarded > 0")
    List<ScoredPick> findScoredByLeagueId(@Param("leagueId") Long leagueId);

    /** Los pronósticos por partido de todas las porras de una edición, con su partido y sus equipos. */
    @Query("SELECT mp FROM MatchPrediction mp JOIN FETCH mp.match m"
            + " LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam WHERE mp.prediction.edition.id = :editionId")
    List<MatchPrediction> findWithMatchByPredictionEditionId(@Param("editionId") Long editionId);

    /** Los pronósticos por partido de una edición con su partido, sus equipos y su usuario (fuera de transacción). */
    @Query("SELECT mp FROM MatchPrediction mp JOIN FETCH mp.prediction p JOIN FETCH p.user"
            + " JOIN FETCH mp.match m LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam"
            + " WHERE p.edition.id = :editionId")
    List<MatchPrediction> findWithMatchAndUserByEditionId(@Param("editionId") Long editionId);

    @Query("SELECT mp FROM MatchPrediction mp JOIN FETCH mp.prediction p LEFT JOIN FETCH p.user"
            + " JOIN FETCH mp.match m LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam"
            + " WHERE mp.match.id = :matchId AND p.edition.league.id = :leagueId")
    List<MatchPrediction> findFriendsByMatchAndLeague(@Param("matchId") Long matchId,
                                                   @Param("leagueId") Long leagueId);

    /**
     * Pares (porra, partido) con algún pronóstico dado (marcador o signo) entre esas porras y esos partidos:
     * lo que ya ha predicho cada una, de varias ligas en una sola consulta.
     */
    @Query("SELECT mp.prediction.id, mp.match.id FROM MatchPrediction mp WHERE mp.prediction.id IN :predictionIds"
            + " AND mp.match.id IN :matchIds AND (mp.homeScore IS NOT NULL OR mp.predictionSign IS NOT NULL)")
    List<Object[]> findAnsweredPairs(@Param("predictionIds") Collection<Long> predictionIds,
                                     @Param("matchIds") Collection<Long> matchIds);

    /** Pares (porra, partido entero) con algún pronóstico dado en los partidos que se juegan desde {@code since}. */
    @Query("SELECT mp.prediction.id, m FROM MatchPrediction mp JOIN mp.match m WHERE mp.prediction.id IN :predictionIds"
            + " AND m.matchDate > :since AND (mp.homeScore IS NOT NULL OR mp.predictionSign IS NOT NULL)")
    List<Object[]> findAnsweredMatchesSince(@Param("predictionIds") Collection<Long> predictionIds,
                                            @Param("since") Instant since);

    List<MatchPrediction> findByMatchId(Long matchId);

    long countByMatchId(Long matchId);

    boolean existsByMatchIdAndPointsAwardedIsNull(Long matchId);

    /** Predicciones sin puntos de partidos terminados que empezaron en el intervalo. */
    @Query("SELECT COUNT(mp) FROM MatchPrediction mp WHERE mp.pointsAwarded IS NULL"
            + " AND mp.match.status = app.porrapp.model.MatchStatusNormalized.FINISHED"
            + " AND mp.match.matchDate >= :since AND mp.match.matchDate < :before")
    long countUnscoredOfFinishedMatches(@Param("since") java.time.Instant since,
                                        @Param("before") java.time.Instant before);

    /** Pares (usuario, partido) que ya tienen predicción en una edición, entre los partidos indicados. */
    @Query("SELECT mp.prediction.user.id, mp.match.id FROM MatchPrediction mp"
            + " WHERE mp.prediction.edition.id = :editionId AND mp.match.id IN :matchIds")
    List<Object[]> findPredictedUserMatchPairs(@Param("editionId") Long editionId,
                                               @Param("matchIds") Collection<Long> matchIds);

    /** Número de predicciones de cada partido en una edición: (id del partido, cuántas). */
    @Query("SELECT mp.match.id, COUNT(mp) FROM MatchPrediction mp WHERE mp.prediction.edition.id = :editionId"
            + " GROUP BY mp.match.id")
    List<Object[]> countByMatchForEdition(@Param("editionId") Long editionId);

    /** Borra las predicciones de una edición sobre los partidos indicados. */
    @org.springframework.data.jpa.repository.Modifying(flushAutomatically = true)
    @Query("DELETE FROM MatchPrediction mp WHERE mp.match.id IN :matchIds"
            + " AND mp.prediction.id IN (SELECT p.id FROM Prediction p WHERE p.edition.id = :editionId)")
    int deleteByEditionIdAndMatchIdIn(@Param("editionId") Long editionId,
                                      @Param("matchIds") Collection<Long> matchIds);

    /** Borra todas las predicciones sobre esos partidos, sean de la liga que sean. */
    @org.springframework.data.jpa.repository.Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM MatchPrediction mp WHERE mp.match.id IN :matchIds")
    int deleteByMatchIdIn(@Param("matchIds") Collection<Long> matchIds);
}
