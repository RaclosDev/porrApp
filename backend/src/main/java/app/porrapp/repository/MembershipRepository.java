package app.porrapp.repository;

import app.porrapp.model.Membership;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface MembershipRepository extends JpaRepository<Membership, Membership.MembershipId> {
    
    @EntityGraph(attributePaths = "user")
    List<Membership> findByLeagueId(Long leagueId);

    long countByLeagueId(Long leagueId);

    /** Los primeros miembros, con quien administra la liga delante y el resto por antigüedad. */
    @EntityGraph(attributePaths = "user")
    @Query("""
            SELECT m FROM Membership m WHERE m.id.leagueId = :leagueId
            ORDER BY CASE WHEN m.id.userId = m.league.adminUser.id THEN 0 ELSE 1 END, m.joinedAt, m.id.userId
            """)
    List<Membership> findFirstMembers(@Param("leagueId") Long leagueId, Limit limit);

    /** Solo los ids de los miembros, sin cargar las filas (sirve justo antes de borrar la liga). */
    @Query("SELECT m.id.userId FROM Membership m WHERE m.id.leagueId = :leagueId")
    List<Long> findUserIdsByLeagueId(@Param("leagueId") Long leagueId);

    List<Membership> findByUserId(Long userId);

    /** Borra en una sentencia todas las pertenencias a una liga. */
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM Membership m WHERE m.league.id = :leagueId")
    int deleteByLeagueId(@Param("leagueId") Long leagueId);
}
