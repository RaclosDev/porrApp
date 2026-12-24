-- Clave con la que se abrieron las inscripciones: si se pierde la respuesta y se repite, no salen dos torneos.
ALTER TABLE poker_sessions ADD COLUMN creation_key varchar(64);
CREATE UNIQUE INDEX uq_poker_sessions_creation_key ON poker_sessions (league_id, creation_key)
    WHERE creation_key IS NOT NULL;
