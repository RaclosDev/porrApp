-- Sube con cada invalidación de los puntos de una porra: un cálculo empezado antes no puede guardarse como bueno.
ALTER TABLE predictions ADD COLUMN score_version bigint NOT NULL DEFAULT 0;

-- Partidos cuya puntuación falló: la sincronización la repite aunque sus pronósticos ya tengan puntos provisionales.
ALTER TABLE matches ADD COLUMN scoring_pending boolean NOT NULL DEFAULT false;
