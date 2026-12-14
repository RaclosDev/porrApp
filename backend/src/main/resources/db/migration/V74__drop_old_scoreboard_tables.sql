-- El marcador antiguo de juegos de mesa (sesiones, rondas y días) lo sustituyeron las tablas board_*
-- (V70), que copiaron sus datos. Desde entonces nada las lee ni las escribe: en producción estaban
-- vacías al borrarlas. Los jugadores (score_tracker_players) siguen en uso y no se tocan.
-- De hija a madre, para no depender de CASCADE.
DROP TABLE IF EXISTS score_tracker_round_changes;
DROP TABLE IF EXISTS score_tracker_scores;
DROP TABLE IF EXISTS score_tracker_rounds;
DROP TABLE IF EXISTS score_session_players;
DROP TABLE IF EXISTS score_tracker_sessions;
DROP TABLE IF EXISTS score_day_players;
DROP TABLE IF EXISTS score_days;
DROP TABLE IF EXISTS score_games;
