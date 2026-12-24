package app.porrapp.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;


@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LeagueMemberDTO {
    private Long userId;
    private String participantName;
    private String role;
    private boolean creator;
    private String paymentStatus;
    private Instant joinedAt;
    /** Cuándo dejó de estar pagado quien ya lo estaba; null si está pagado, no ha pagado nunca o no hay cuota. */
    private Instant unpaidSince;
    /** Si su último pago duró poco (quizá un toque de más), cuándo se marcó y desde cuándo estaba sin pagar antes. */
    private Instant paidSince;
    private Instant unpaidBefore;
    // Lombok genera isAdmin(); sin @JsonProperty, Jackson lo publicaría como "admin".
    @JsonProperty("isAdmin")
    private boolean admin;
    /** URL (versionada) de la foto de perfil, o null si no tiene. */
    private String avatarUrl;
}
