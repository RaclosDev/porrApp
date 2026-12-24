-- Fechas que ha tenido un partido oficial y cuándo se cambió cada una («fecha@cambio;», en milisegundos). Con ellas
-- se sabe si ya se había cerrado en cada liga: un retraso de menos de seis horas no lo vuelve a abrir. Los partidos
-- que ya existen no tienen ninguna y se cierran como hasta ahora.
ALTER TABLE matches ADD COLUMN past_dates TEXT;
