package app.porrapp.repository;

import app.porrapp.model.MatchReminderSent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

@Repository
public interface MatchReminderSentRepository extends JpaRepository<MatchReminderSent, MatchReminderSent.Key> {

    @Query("SELECT r.id FROM MatchReminderSent r WHERE r.id.matchId IN :matchIds")
    List<MatchReminderSent.Key> findKeysByMatchIdIn(@Param("matchIds") Collection<Long> matchIds);

    List<MatchReminderSent> findByIdMatchId(Long matchId);

    /** Si a esa persona ya le salió un recordatorio por ese camino desde entonces. */
    @Query("SELECT COUNT(r) > 0 FROM MatchReminderSent r WHERE r.id.userId = :userId"
            + " AND r.channel = :channel AND r.sentAt > :since")
    boolean existsForUserByChannelSince(@Param("userId") Long userId, @Param("channel") String channel,
                                        @Param("since") java.time.Instant since);
}
