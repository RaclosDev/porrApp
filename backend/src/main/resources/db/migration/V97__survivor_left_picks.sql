-- Superviviente: lo que llevaba cada jornada ya empezada quien salió de la liga (o fue expulsado). Si vuelve, sigue
-- contando, con el resultado que tenga entonces su partido.
CREATE TABLE survivor_left_picks (
    league_id BIGINT NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
    user_id   BIGINT NOT NULL REFERENCES app_users (id) ON DELETE CASCADE,
    round     TEXT   NOT NULL,
    -- Vacíos si aún no había elegido.
    match_id  BIGINT REFERENCES matches (id) ON DELETE SET NULL,
    sign      VARCHAR(1),
    PRIMARY KEY (league_id, user_id, round)
);
CREATE INDEX idx_survivor_left_picks_user ON survivor_left_picks (user_id);
CREATE INDEX idx_survivor_left_picks_match ON survivor_left_picks (match_id);
