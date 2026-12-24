-- Jugador que la app creó para una cuenta al entrar en la liga, sin que nadie lo apuntara. Mientras no haya jugado
-- ni dicho que es nuevo, esa persona puede decir que en realidad es otro de los ya apuntados a mano.
ALTER TABLE score_tracker_players ADD COLUMN created_for_account BOOLEAN NOT NULL DEFAULT FALSE;
