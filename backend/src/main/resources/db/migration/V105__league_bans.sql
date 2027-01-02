-- Expulsados de cada liga: no pueden volver a entrar con el código, que ya no cambia al expulsar, hasta que quien
-- administra los deje.
CREATE TABLE league_bans (
    league_id BIGINT      NOT NULL REFERENCES leagues (id) ON DELETE CASCADE,
    user_id   BIGINT      NOT NULL REFERENCES app_users (id) ON DELETE CASCADE,
    banned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (league_id, user_id)
);
CREATE INDEX idx_league_bans_user ON league_bans (user_id);
