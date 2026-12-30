package app.porrapp.repository;

import app.porrapp.model.Match;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.domain.Pageable;
import app.porrapp.model.MatchStatusNormalized;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

/**
 * Los equipos de un partido son perezosos: cada lectura que devuelve partidos los trae en la misma
 * consulta (los controladores los leen ya fuera de la transacción), salvo las que solo miran fechas.
 */
@Repository
public interface MatchRepository extends JpaRepository<Match, Long> {

    @Override
    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    Optional<Match> findById(Long id);

    @Override
    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    List<Match> findAllById(Iterable<Long> ids);

    @Override
    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    List<Match> findAll();

    // Missing teams remain visible; only two explicit placeholders hide a match.
    String RADAR_MATCHES = """
            SELECT m FROM Match m LEFT JOIN FETCH m.homeTeam h LEFT JOIN FETCH m.awayTeam a
            LEFT JOIN FETCH m.competition rc LEFT JOIN FETCH m.winnerTeam
            WHERE (:competitionId IS NULL OR m.competition.id = :competitionId)
              AND (rc IS NULL OR rc.externalId IS NULL OR rc.externalId <> 'f1')
              AND (h IS NULL OR a IS NULL OR NOT (
                (LOWER(h.name) IN ('por definir', 'tbd') OR LOWER(COALESCE(h.nameEn, '')) = 'tbd')
                AND (LOWER(a.name) IN ('por definir', 'tbd') OR LOWER(COALESCE(a.nameEn, '')) = 'tbd')))
            """;

    /**
     * En juego o a punto de empezar. Aquí sí hacen falta los dos rivales reales: un evento sin
     * equipos (un cruce aún por definir) no se puede anunciar como partido en directo.
     */
    @Query(RADAR_MATCHES + """
              AND h IS NOT NULL AND a IS NOT NULL
              AND LOWER(h.name) NOT IN ('por definir', 'tbd') AND LOWER(COALESCE(h.nameEn, '')) <> 'tbd'
              AND LOWER(a.name) NOT IN ('por definir', 'tbd') AND LOWER(COALESCE(a.nameEn, '')) <> 'tbd'
              AND (m.finished = FALSE OR m.finished IS NULL)
              AND (m.status IS NULL OR m.status IN :statuses)
              AND m.matchDate > :past AND m.matchDate < :soon
            ORDER BY m.matchDate DESC, m.id
            """)
    List<Match> findRadarLive(@Param("competitionId") Long competitionId,
                             @Param("past") Instant past, @Param("soon") Instant soon,
                             @Param("statuses") Collection<MatchStatusNormalized> statuses);

    /**
     * Primer partido de la fase regular: los de jornada numerada, los de grupos o los que no tienen ronda (ni
     * eliminatorias ni rondas previas). Null si aún no hay ninguno.
     */
    @Query("SELECT MIN(m.matchDate) FROM Match m WHERE m.competition.id = :competitionId"
            + " AND (m.round IS NULL OR m.round = 'group' OR m.round LIKE 'Jornada %')")
    java.time.Instant findFirstRegularPhaseDate(@Param("competitionId") Long competitionId);

    /** Partidos de la fase regular, los mismos que {@link #findFirstRegularPhaseDate}. */
    @Query("SELECT m FROM Match m WHERE m.competition.id = :competitionId"
            + " AND (m.round IS NULL OR m.round = 'group' OR m.round LIKE 'Jornada %')")
    List<Match> findRegularPhase(@Param("competitionId") Long competitionId);

    /** El proveedor ha cambiado la fecha de algún partido de la competición. */
    boolean existsByCompetitionIdAndPastDatesIsNotNull(Long competitionId);

    @Modifying
    @Transactional
    @Query("UPDATE Match m SET m.scoringPending = :pending WHERE m.id = :id")
    int setScoringPending(@Param("id") Long id, @Param("pending") boolean pending);

    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    List<Match> findByCompetitionIdAndStatus(Long competitionId, app.porrapp.model.MatchStatusNormalized status);

    /** Partidos de una competición con una ronda numerada ("Jornada 12"). */
    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    List<Match> findByCompetitionIdAndRoundStartingWith(Long competitionId, String roundPrefix);

    /** Todos los partidos de una ronda exacta ("Jornada 16", "UFC 335: Oliveira vs. Lopes"), por fecha. */
    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    @Query("SELECT m FROM Match m WHERE m.competition.id = :competitionId AND m.round = :round ORDER BY m.matchDate ASC, m.id")
    List<Match> findByCompetitionIdAndRoundOrderByMatchDateAsc(@Param("competitionId") Long competitionId,
                                                              @Param("round") String round);

    @Query(RADAR_MATCHES + " AND m.finished = TRUE ORDER BY m.matchDate DESC, m.id")
    List<Match> findRadarLast(@Param("competitionId") Long competitionId, Pageable pageable);

    @Query(RADAR_MATCHES + """
              AND m.finished = FALSE AND (m.status IS NULL OR m.status = :scheduled)
              AND m.matchDate > :now
            ORDER BY m.matchDate ASC, m.id
            """)
    List<Match> findRadarNext(@Param("competitionId") Long competitionId, @Param("now") Instant now,
                             @Param("scheduled") MatchStatusNormalized scheduled, Pageable pageable);

    /** Con sus equipos en la misma consulta: la sincronización la llama una vez por evento. */
    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    Optional<Match> findByExternalId(String externalId);

    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    List<Match> findByCompetitionId(Long competitionId);

    /**
     * Borra todos los partidos de la competición con una sola sentencia. Lo que cuelga de cada partido (pronósticos,
     * peleas, fines de semana de F1, incidencias, recordatorios, partidos elegidos) lo borra la base de datos con
     * su {@code ON DELETE CASCADE}, como al borrarlos uno a uno.
     */
    @org.springframework.data.jpa.repository.Modifying(flushAutomatically = true)
    @Query("DELETE FROM Match m WHERE m.competition.id = :competitionId")
    int deleteByCompetitionId(@Param("competitionId") Long competitionId);

    /**
     * Partidos de esas competiciones que empezaron en el intervalo y siguen sin jugar o en juego: la
     * sincronización no los ha cerrado. Un aplazado, suspendido o cancelado tiene su propio estado y no cuenta.
     */
    @Query("SELECT COUNT(m) FROM Match m WHERE m.competition.id IN :competitionIds"
            + " AND m.matchDate >= :since AND m.matchDate < :before"
            + " AND (m.status IS NULL OR m.status IN (app.porrapp.model.MatchStatusNormalized.SCHEDULED,"
            + " app.porrapp.model.MatchStatusNormalized.LIVE, app.porrapp.model.MatchStatusNormalized.PAUSED))")
    long countStartedAndNotClosed(@Param("competitionIds") java.util.Collection<Long> competitionIds,
                                  @Param("since") java.time.Instant since, @Param("before") java.time.Instant before);

    /** Los partidos con algún pronóstico en la edición, con sus equipos. */
    @Query("SELECT m FROM Match m LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam WHERE m.id IN"
            + " (SELECT mp.match.id FROM MatchPrediction mp WHERE mp.prediction.edition.id = :editionId)")
    List<Match> findPredictedByEditionId(@Param("editionId") Long editionId);

    /** Los partidos de varias competiciones a la vez. */
    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    List<Match> findByCompetitionIdIn(Collection<Long> competitionIds);

    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    @Query("SELECT m FROM Match m WHERE m.competition.id = :competitionId ORDER BY m.matchDate ASC, m.id")
    List<Match> findByCompetitionIdOrderByMatchDateAsc(@Param("competitionId") Long competitionId);

    long countByCompetitionId(Long competitionId);

    /** Si la competición tiene algún partido que empiece en ese intervalo. */
    boolean existsByCompetitionIdAndMatchDateBetween(Long competitionId, Instant from, Instant to);

    /** Primer partido de la competición que empieza a partir de esa fecha. */
    Optional<Match> findFirstByCompetitionIdAndMatchDateGreaterThanEqualOrderByMatchDateAsc(Long competitionId, Instant date);

    /** Si la competición guarda algún partido anterior a esa fecha. */
    boolean existsByCompetitionIdAndMatchDateBefore(Long competitionId, Instant date);

    /** Si la competición guarda algún partido posterior a esa fecha. */
    boolean existsByCompetitionIdAndMatchDateAfter(Long competitionId, Instant date);

    /** Partidos de la competición anteriores a esa fecha. */
    long countByCompetitionIdAndMatchDateBefore(Long competitionId, Instant date);

    /**
     * De los anteriores a esa fecha, los que aún pueden jugarse: ni terminados, ni cancelados, abandonados
     * o aplazados (un aplazado que sigue así cuando el proveedor ya ha cambiado de temporada no se va a jugar).
     */
    @Query("SELECT COUNT(m) FROM Match m WHERE m.competition.id = :competitionId AND m.matchDate < :date"
            + " AND (m.finished IS NULL OR m.finished = false) AND (m.status IS NULL OR m.status NOT IN ("
            + "app.porrapp.model.MatchStatusNormalized.CANCELLED, app.porrapp.model.MatchStatusNormalized.POSTPONED, "
            + "app.porrapp.model.MatchStatusNormalized.ABANDONED))")
    long countPendingBefore(@Param("competitionId") Long competitionId, @Param("date") Instant date);

    // Estas dos solo sirven para leer la fecha: no traen los equipos.
    Optional<Match> findFirstByCompetitionIdAndMatchDateBeforeOrderByMatchDateAsc(Long competitionId, Instant date);

    Optional<Match> findFirstByCompetitionIdAndMatchDateBeforeOrderByMatchDateDesc(Long competitionId, Instant date);

    /** Ids de los partidos de la competición desde esa fecha. */
    @Query("SELECT m.id FROM Match m WHERE m.competition.id = :competitionId AND m.matchDate >= :date")
    List<Long> findIdsByCompetitionIdFrom(@Param("competitionId") Long competitionId, @Param("date") Instant date);

    /** Ids de los partidos de la competición que el proveedor conoce por alguno de esos identificadores. */
    @Query("SELECT m.id FROM Match m WHERE m.competition.id = :competitionId AND m.externalId IN :externalIds")
    List<Long> findIdsByCompetitionIdAndExternalIdIn(@Param("competitionId") Long competitionId,
                                                     @Param("externalIds") Collection<String> externalIds);

    /** Pasa esos partidos a otra fila de competición (la temporada nueva). */
    @org.springframework.data.jpa.repository.Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE Match m SET m.competition = :competition WHERE m.id IN :ids")
    int moveToCompetition(@Param("ids") java.util.Collection<Long> ids,
                          @Param("competition") app.porrapp.model.Competition competition);

    /**
     * Por competición: partidos, partidos por jugar (un aplazado sin fecha nueva no lo está) y partidos de fase de
     * grupos. Sirve para saber al crear una liga si la competición ya acabó y si tiene grupos que pronosticar.
     */
    @Query("SELECT m.competition.id, COUNT(m), SUM(CASE WHEN m.finished = true OR m.status IN ("
            + "app.porrapp.model.MatchStatusNormalized.CANCELLED, app.porrapp.model.MatchStatusNormalized.POSTPONED, "
            + "app.porrapp.model.MatchStatusNormalized.ABANDONED) THEN 0 ELSE 1 END), "
            + "SUM(CASE WHEN m.groupName IS NOT NULL AND m.groupName <> '' THEN 1 ELSE 0 END) "
            + "FROM Match m WHERE m.competition IS NOT NULL GROUP BY m.competition.id")
    List<Object[]> calendarStatsByCompetition();

    /**
     * Partidos de una competición que pueden ser de una jornada ({@code MatchRound.lookup}): por ronda o
     * grupo, por día o sin fecha. Con sus equipos, en una sola consulta.
     */
    @Query("""
            SELECT m FROM Match m LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam
            WHERE m.competition.id = :competitionId
              AND (LOWER(m.round) IN :names OR LOWER(m.groupName) IN :names
                   OR (m.matchDate >= :dayStart AND m.matchDate < :dayEnd)
                   OR (:undated = TRUE AND m.matchDate IS NULL))
            ORDER BY m.matchDate ASC, m.id
            """)
    List<Match> findRoundCandidates(@Param("competitionId") Long competitionId,
                                    @Param("names") Collection<String> names,
                                    @Param("dayStart") Instant dayStart,
                                    @Param("dayEnd") Instant dayEnd,
                                    @Param("undated") boolean undated);
    /** Filas de V34 que aún apuntan a los equipos provisionales de V33.1. */
    @Query("""
            SELECT m FROM Match m JOIN FETCH m.competition c
            JOIN FETCH m.homeTeam h JOIN FETCH m.awayTeam a LEFT JOIN FETCH m.winnerTeam
            WHERE c.externalId = 'esp.1' AND m.id > :afterId AND m.externalId IS NOT NULL
              AND (h.name LIKE 'Equipo LaLiga %' OR a.name LIKE 'Equipo LaLiga %')
            ORDER BY m.id
            """)
    List<Match> findLegacyPlaceholderFixtures(@Param("afterId") long afterId, Pageable pageable);

    /** Como {@link #findUnfinishedStartingBetween}, para varias competiciones a la vez. */
    @Query("SELECT m FROM Match m LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam"
            + " WHERE m.competition.id IN :competitionIds AND m.matchDate > :from AND m.matchDate <= :to"
            + " AND (m.finished = FALSE OR m.finished IS NULL)")
    List<Match> findUnfinishedStartingBetweenIn(@Param("competitionIds") Collection<Long> competitionIds,
                                                @Param("from") Instant from, @Param("to") Instant to);

    /** Partidos sin terminar de una competición que empiezan dentro del intervalo, con sus equipos. */
    @Query("SELECT m FROM Match m LEFT JOIN FETCH m.homeTeam LEFT JOIN FETCH m.awayTeam"
            + " WHERE m.competition.id = :competitionId AND m.matchDate > :from AND m.matchDate <= :to"
            + " AND (m.finished = FALSE OR m.finished IS NULL)")
    List<Match> findUnfinishedStartingBetween(@Param("competitionId") Long competitionId,
                                              @Param("from") Instant from, @Param("to") Instant to);

    /**
     * Partidos de la competición que aún cuentan: sin terminar, sin fecha o que empiezan desde {@code since}.
     * Si no queda ninguno, la competición ya se jugó entera.
     */
    @Query("SELECT COUNT(m) FROM Match m WHERE m.competition.id = :competitionId"
            + " AND (m.finished = FALSE OR m.finished IS NULL OR m.matchDate IS NULL OR m.matchDate >= :since)")
    long countOpenOrStartingSince(@Param("competitionId") Long competitionId, @Param("since") Instant since);

    /**
     * Si alguna de esas competiciones tiene un partido por jugar: ni terminado ni cancelado. El descanso de un cuadro
     * propio no se juega; un cruce oficial sin visitante sí cuenta, porque espera rival.
     */
    @Query("SELECT CASE WHEN COUNT(m) > 0 THEN TRUE ELSE FALSE END FROM Match m"
            + " WHERE m.competition.id IN :competitionIds"
            + " AND (m.finished = FALSE OR m.finished IS NULL)"
            + " AND (m.status IS NULL OR m.status <> app.porrapp.model.MatchStatusNormalized.CANCELLED)"
            + " AND NOT (m.awayTeam IS NULL AND m.homeTeam IS NOT NULL AND m.competition.ownerLeague IS NOT NULL"
            + " AND m.round LIKE 'bracket-%')")
    boolean existsOpenInCompetitions(@Param("competitionIds") Collection<Long> competitionIds);

    /** De esas competiciones, las que tienen algún partido por jugar (como {@link #existsOpenInCompetitions}, una a una). */
    @Query("SELECT c.id FROM Competition c WHERE c.id IN :competitionIds AND EXISTS (SELECT 1 FROM Match m"
            + " WHERE m.competition.id = c.id AND (m.finished = FALSE OR m.finished IS NULL)"
            + " AND (m.status IS NULL OR m.status <> app.porrapp.model.MatchStatusNormalized.CANCELLED)"
            + " AND NOT (m.awayTeam IS NULL AND m.homeTeam IS NOT NULL AND c.ownerLeague IS NOT NULL"
            + " AND m.round LIKE 'bracket-%'))")
    List<Long> findCompetitionIdsWithOpenMatches(@Param("competitionIds") Collection<Long> competitionIds);

    /** Competiciones con algún partido sin terminar cuyo inicio cae en el intervalo (partidos en juego). */
    @Query("SELECT DISTINCT m.competition.id FROM Match m WHERE (m.finished = FALSE OR m.finished IS NULL)"
            + " AND m.matchDate BETWEEN :from AND :to")
    List<Long> findCompetitionIdsWithOpenMatchesBetween(@Param("from") Instant from, @Param("to") Instant to);

    /** Inicio de la última pelea de cada velada (ronda) de la competición: {@code [ronda, fecha]}. */
    @Query("SELECT m.round, MAX(m.matchDate) FROM Match m WHERE m.competition.id = :competitionId"
            + " AND m.round IN :rounds GROUP BY m.round")
    List<Object[]> lastMatchDateByRound(@Param("competitionId") Long competitionId,
                                        @Param("rounds") Collection<String> rounds);
}
