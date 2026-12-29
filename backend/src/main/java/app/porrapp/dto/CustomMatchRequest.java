package app.porrapp.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDateTime;

public record CustomMatchRequest(@NotNull Long homeTeamId, Long awayTeamId,
                                 LocalDateTime matchDate, @Size(max = 255) String round) {
    public CustomMatchRequest(Long homeTeamId, Long awayTeamId, LocalDateTime matchDate) {
        this(homeTeamId, awayTeamId, matchDate, null);
    }
}
