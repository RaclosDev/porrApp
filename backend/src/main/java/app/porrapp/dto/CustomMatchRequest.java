package app.porrapp.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import tools.jackson.databind.annotation.JsonDeserialize;

import java.time.Instant;

public record CustomMatchRequest(@NotNull Long homeTeamId, Long awayTeamId,
                                 @JsonDeserialize(using = MadridDateTimeDeserializer.class) Instant matchDate,
                                 @Size(max = 255) String round) {
    public CustomMatchRequest(Long homeTeamId, Long awayTeamId, Instant matchDate) {
        this(homeTeamId, awayTeamId, matchDate, null);
    }
}
