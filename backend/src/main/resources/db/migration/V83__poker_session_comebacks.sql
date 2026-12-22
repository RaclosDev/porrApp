-- Eliminados que volvieron con una recompra: [{"playerId": 1, "rebuys": 1, "after": [ids que cayeron antes]}].
-- Al deshacer esa recompra, el jugador vuelve a su puesto entre los eliminados.
ALTER TABLE poker_sessions
    ADD COLUMN comebacks jsonb NOT NULL DEFAULT '[]';
