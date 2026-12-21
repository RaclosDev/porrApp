-- Quién juega el torneo de una quedada, aparte de lo que cada uno contesta a «¿vienes?». Los torneos ya
-- empezados no lo tienen marcado y siguen saliendo de las respuestas.
ALTER TABLE board_night_players ADD COLUMN in_tournament boolean NOT NULL DEFAULT false;

-- Clave de quien crea la partida: repetir la petición no crea otra.
ALTER TABLE board_matches ADD COLUMN client_request_id uuid;
CREATE UNIQUE INDEX uq_board_matches_request ON board_matches (league_id, client_request_id)
    WHERE client_request_id IS NOT NULL;
