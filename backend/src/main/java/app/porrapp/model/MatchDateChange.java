package app.porrapp.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.time.Instant;

/**
 * Alguien cambió la fecha de un partido de su competición y con ello lo cerró o lo volvió a abrir, con
 * predicciones ya hechas: su predicción de ese partido ya no puede cambiar.
 */
@Entity
@Table(name = "match_date_changes")
@IdClass(MatchDateChange.Key.class)
@Getter @NoArgsConstructor @AllArgsConstructor
public class MatchDateChange {

    @Id
    @Column(name = "match_id")
    private Long matchId;

    @Id
    @Column(name = "user_id")
    private Long userId;

    @Column(name = "changed_at", nullable = false)
    private Instant changedAt;

    @EqualsAndHashCode @NoArgsConstructor @AllArgsConstructor
    public static class Key implements Serializable {
        private Long matchId;
        private Long userId;
    }
}
