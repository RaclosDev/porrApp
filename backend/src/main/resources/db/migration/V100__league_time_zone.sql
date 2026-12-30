-- Zona horaria de cada liga, la de quien la crea: decide qué partidos son del mismo día y de la misma semana. Nula es
-- la de Madrid, la que tienen todas las que ya existen.
ALTER TABLE editions ADD COLUMN time_zone VARCHAR(60);
