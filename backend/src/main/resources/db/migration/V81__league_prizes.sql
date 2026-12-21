-- Calculadora de premios de una porra: cuota, cada cuánto se paga y cómo se reparte el bote. Es solo la
-- configuración que escribe quien administra; los premios se calculan con los puntos de la liga.
CREATE TABLE league_prizes (
    league_id   BIGINT PRIMARY KEY REFERENCES leagues (id) ON DELETE CASCADE,
    config_json TEXT        NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
