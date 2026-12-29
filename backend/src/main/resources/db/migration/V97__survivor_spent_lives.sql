-- Superviviente: jornadas sin ganar de quien salió de la liga (o fue expulsado). Si vuelve, siguen contando.
CREATE TABLE survivor_spent_lives (
    league_id BIGINT  NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
    user_id   BIGINT  NOT NULL REFERENCES app_users (id) ON DELETE CASCADE,
    round     TEXT    NOT NULL,
    lost_at   TIMESTAMP WITH TIME ZONE,
    -- No eligió equipo en esa jornada.
    missed    BOOLEAN NOT NULL,
    -- Su equipo empató: gasta la vida o no según la regla que tenga la liga en cada momento.
    draw      BOOLEAN NOT NULL,
    PRIMARY KEY (league_id, user_id, round)
);
CREATE INDEX idx_survivor_spent_lives_user ON survivor_spent_lives (user_id);
