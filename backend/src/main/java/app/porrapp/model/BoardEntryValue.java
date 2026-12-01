package app.porrapp.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.io.Serializable;
import java.util.Map;

/** Lo que apuntó un lado en un apunte: puntos, si lo ganó y sus contadores extra. */
@Entity
@Table(name = "board_entry_values")
@IdClass(BoardEntryValue.Key.class)
@Getter @Setter @NoArgsConstructor @AllArgsConstructor @Builder
public class BoardEntryValue {

    @Id
    @Column(name = "entry_id")
    private Long entryId;

    @Id
    @Column(name = "side_id")
    private Long sideId;

    private Long points;

    @Column(nullable = false)
    private boolean won;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(columnDefinition = "jsonb")
    private Map<String, Long> extras;

    @EqualsAndHashCode @NoArgsConstructor @AllArgsConstructor
    public static class Key implements Serializable {
        private Long entryId;
        private Long sideId;
    }
}
