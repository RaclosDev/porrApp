package app.porrapp.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.time.Instant;

/** Alguien expulsado de una liga: no puede volver a entrar hasta que quien administra lo deje. */
@Entity
@Table(name = "league_bans")
@Getter @NoArgsConstructor @AllArgsConstructor
public class LeagueBan {

    @EmbeddedId
    private Key id;

    @Column(name = "banned_at", nullable = false)
    private Instant bannedAt;

    @Embeddable
    public record Key(@Column(name = "league_id") Long leagueId, @Column(name = "user_id") Long userId)
            implements Serializable {
    }
}
