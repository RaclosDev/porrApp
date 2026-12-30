-- El Apertura y el Clausura de la Liga MX son temporadas distintas: jornadas desde la 1, tabla y campeón propios.
-- La fila vigente guardaba los dos juntos como «2026/27». Aquí solo toma el nombre del torneo que ya se ha jugado: la
-- importación diaria la archiva y pasa los partidos del Clausura a una fila nueva.
UPDATE competitions
SET season = 'Apertura 2026'
WHERE external_id = 'mex.1' AND season = '2026/27' AND archived_at IS NULL;
