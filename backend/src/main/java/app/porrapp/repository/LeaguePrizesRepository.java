package app.porrapp.repository;

import app.porrapp.model.LeaguePrizes;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface LeaguePrizesRepository extends JpaRepository<LeaguePrizes, Long> {

    /** Configuraciones que contienen ese texto (la clave de un participante, entre comillas). */
    List<LeaguePrizes> findByConfigJsonContaining(String text);
}
