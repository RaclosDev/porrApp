-- La noche de juegos se termina a mano. active_at es la última vez que se empezó o apuntó algo; asked_at, cuándo se
-- preguntó «¿seguís jugando?» por llevar horas sin apuntar; closed_at, cuándo se terminó (a mano o sola).
ALTER TABLE board_nights ADD COLUMN active_at TIMESTAMPTZ;
ALTER TABLE board_nights ADD COLUMN asked_at TIMESTAMPTZ;
ALTER TABLE board_nights ADD COLUMN closed_at TIMESTAMPTZ;

-- Las de días pasados ya estaban cerradas; la de hoy, si se ha jugado, sigue abierta.
UPDATE board_nights SET closed_at = now()
WHERE played_on < ((now() AT TIME ZONE 'Europe/Madrid') - INTERVAL '6 hours')::date;
UPDATE board_nights n SET active_at = now()
WHERE n.closed_at IS NULL AND EXISTS (SELECT 1 FROM board_matches m WHERE m.night_id = n.id);

CREATE INDEX idx_board_nights_open ON board_nights (active_at) WHERE closed_at IS NULL;
