-- Los avisos de póker y los de juegos de mesa tienen cada uno su interruptor. Nacen activados:
-- nadie deja de recibir lo que ya recibía.
ALTER TABLE app_users
    ADD COLUMN poker_alerts_enabled boolean DEFAULT true NOT NULL,
    ADD COLUMN board_game_alerts_enabled boolean DEFAULT true NOT NULL;

-- Tampoco empieza a recibirlos quien ya los tenía apagados: los de póker llegaban con cualquier aviso
-- activado y los de juegos de mesa con el de «alguien se une a mis ligas».
UPDATE app_users SET poker_alerts_enabled = false
WHERE NOT match_reminders_enabled AND NOT member_joined_alerts_enabled AND NOT matchday_finished_alerts_enabled;
UPDATE app_users SET board_game_alerts_enabled = false WHERE NOT member_joined_alerts_enabled;
