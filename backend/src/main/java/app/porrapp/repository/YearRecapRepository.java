package app.porrapp.repository;

import app.porrapp.model.YearRecap;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface YearRecapRepository extends JpaRepository<YearRecap, Long> {

    @Query("SELECT r FROM YearRecap r JOIN FETCH r.user WHERE r.token = :token")
    Optional<YearRecap> findByToken(@Param("token") String token);

    @Query("SELECT r FROM YearRecap r JOIN FETCH r.user u ORDER BY r.year DESC, u.participantName")
    List<YearRecap> findAllWithUser();

    // Cada apunte, en una sola sentencia: dos móviles a la vez no se pisan la cuenta ni la primera hora.
    @Modifying
    @Query("""
            UPDATE YearRecap r SET r.openCount = r.openCount + 1, r.lastOpenedAt = :now,
                r.firstOpenedAt = COALESCE(r.firstOpenedAt, :now) WHERE r.token = :token""")
    int markOpened(@Param("token") String token, @Param("now") Instant now);

    @Modifying
    @Query("UPDATE YearRecap r SET r.finishedAt = :now WHERE r.token = :token AND r.finishedAt IS NULL")
    int markFinished(@Param("token") String token, @Param("now") Instant now);

    @Modifying
    @Query("UPDATE YearRecap r SET r.sharedAt = :now WHERE r.token = :token AND r.sharedAt IS NULL")
    int markShared(@Param("token") String token, @Param("now") Instant now);
}
