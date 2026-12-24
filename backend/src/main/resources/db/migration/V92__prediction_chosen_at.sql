-- Cuándo se eligió lo guardado, que sin conexión puede ser bastante antes de cuando llega: entre dos móviles gana lo
-- elegido más tarde. Null en lo guardado antes de esta migración.
ALTER TABLE pronosticos_partido ADD COLUMN chosen_at TIMESTAMPTZ;
ALTER TABLE predictions ADD COLUMN bracket_chosen_at TIMESTAMPTZ;
