package app.porrapp.repository;

import app.porrapp.model.PokerSession;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface PokerSessionRepository extends JpaRepository<PokerSession, Long> {
    @org.springframework.data.jpa.repository.Query("select distinct s.leagueId from PokerSession s where s.startedAt is not null and s.closedAt is null")
    List<Long> findRunningLeagueIds();

    /** Del más reciente al más antiguo; el mismo día, por la hora anunciada (sin hora cuenta como el último del día). */
    List<PokerSession> findByLeagueIdAndClosedAtIsNotNullOrderByScheduledOnDescStartTimeDescIdDesc(Long leagueId);

    List<PokerSession> findByLeagueIdAndClosedAtIsNullOrderByScheduledOnAscStartTimeAscIdAsc(Long leagueId);

    Optional<PokerSession> findByIdAndLeagueId(Long id, Long leagueId);

    Optional<PokerSession> findByLeagueIdAndCreationKey(Long leagueId, String creationKey);

    List<PokerSession> findByLeagueId(Long leagueId);

    /** Los torneos en juego o ya cerrados que ha jugado quien ocupa ese sitio ({@code [{"playerId": 7}]}). */
    @org.springframework.data.jpa.repository.Query(nativeQuery = true, value = """
            select * from poker_sessions where league_id = :leagueId and started_at is not null
            and entries @> cast(:seat as jsonb)""")
    List<PokerSession> findPlayed(Long leagueId, String seat);

    long countByLeagueIdAndClosedAtIsNull(Long leagueId);

    /** Torneos en juego o por jugar de varias ligas: solo su liga, día, hora y si han empezado; antes los en juego. */
    @org.springframework.data.jpa.repository.Query("""
            select s.leagueId, s.scheduledOn, s.startTime, s.startedAt from PokerSession s
            where s.leagueId in :leagueIds and s.closedAt is null and (s.startedAt is not null or s.scheduledOn >= :today)
            order by case when s.startedAt is null then 1 else 0 end, s.scheduledOn, s.startTime, s.id""")
    List<Object[]> findUpcoming(java.util.Collection<Long> leagueIds, java.time.LocalDate today);

    List<PokerSession> findByLeagueIdInOrderByScheduledOnAscStartTimeAscIdAsc(java.util.Collection<Long> leagueIds);
}
