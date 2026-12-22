-- Quién cambió la fecha de un partido de su competición cerrándolo o volviéndolo a abrir con predicciones ya
-- hechas: pudo ver las de los demás, así que la suya de ese partido se queda como estaba.
CREATE TABLE match_date_changes (
    match_id   BIGINT      NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
    user_id    BIGINT      NOT NULL REFERENCES app_users (id) ON DELETE CASCADE,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (match_id, user_id)
);
CREATE INDEX idx_match_date_changes_user ON match_date_changes (user_id);

-- Con cierre por jornadas, un partido muy adelantado se cierra solo y ya no arrastra al resto de su jornada. En
-- las ligas que ya existen, una jornada cerrada antes de este cambio sigue cerrada (ya se ven las predicciones);
-- en las nuevas no hay fecha y la regla vale desde el principio.
ALTER TABLE editions ADD COLUMN early_matches_since TIMESTAMPTZ DEFAULT now();
ALTER TABLE editions ALTER COLUMN early_matches_since DROP DEFAULT;
