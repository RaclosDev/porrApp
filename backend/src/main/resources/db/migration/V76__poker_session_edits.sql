-- Registro de las correcciones a mano que hace el organizador o la administración en un torneo:
-- [{"at": epoch ms, "by": "nombre", "text": "..."}]. Lo ven los miembros de la liga.
ALTER TABLE poker_sessions
    ADD COLUMN edits jsonb NOT NULL DEFAULT '[]';
