-- Clasificación final de la fase regular de una competición (la fase de liga de la Champions, la temporada
-- regular de la NBA…), congelada al terminar con el puesto y la zona de cada equipo. Es la que corrige las
-- predicciones de zonas: la tabla en directo del proveedor cambia hasta el último partido y después pasa a
-- la temporada siguiente. Cada temporada es su propia fila de competitions; table_key separa los grupos, las
-- conferencias o los torneos de una misma temporada (Apertura y Clausura de la Liga MX).
CREATE TABLE season_standings (
    competition_id BIGINT       NOT NULL REFERENCES competitions (id) ON DELETE CASCADE,
    table_key      VARCHAR(120) NOT NULL,
    team_id        BIGINT       NOT NULL REFERENCES teams (id),
    rank           INTEGER      NOT NULL,
    zone_key       VARCHAR(40),
    frozen_at      timestamptz  NOT NULL,
    PRIMARY KEY (competition_id, table_key, team_id)
);
