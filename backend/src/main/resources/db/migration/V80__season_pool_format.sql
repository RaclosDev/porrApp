-- Ligas de temporada completa (pool_format SEASON): en una sola liga, las zonas en las que acaba cada equipo
-- de la fase regular, sus jornadas si la liga las incluye y quién pasa cada eliminatoria. season_phases dice
-- qué fases juega («STANDINGS,MATCHDAYS,KNOCKOUTS»); en el resto de formatos queda vacío.
ALTER TABLE editions DROP CONSTRAINT editions_bet_mode_check;
ALTER TABLE editions ADD CONSTRAINT editions_bet_mode_check
    CHECK (pool_format IN ('FULL_BRACKET', 'KNOCKOUTS_ONLY', 'MATCH_DAY', 'SURVIVOR', 'GRAND_PRIX', 'SEASON'));
ALTER TABLE editions ADD COLUMN season_phases varchar(60);

-- Puntos de las zonas de la fase regular, aparte de los del cuadro y los de los partidos.
ALTER TABLE predictions ADD COLUMN standings_points integer DEFAULT 0;
