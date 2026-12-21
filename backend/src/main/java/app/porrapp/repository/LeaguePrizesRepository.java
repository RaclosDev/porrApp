package app.porrapp.repository;

import app.porrapp.model.LeaguePrizes;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface LeaguePrizesRepository extends JpaRepository<LeaguePrizes, Long> {
}
