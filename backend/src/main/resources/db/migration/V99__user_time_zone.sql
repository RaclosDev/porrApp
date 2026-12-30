-- Zona horaria del dispositivo de cada persona («America/Mexico_City»): la hora de sus avisos. Nula es la de Madrid.
ALTER TABLE app_users ADD COLUMN time_zone VARCHAR(60);
