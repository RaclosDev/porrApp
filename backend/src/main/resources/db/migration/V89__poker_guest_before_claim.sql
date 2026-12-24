-- Cómo era un invitado de póker justo antes de que una cuenta dijera ser él: su nombre y sus torneos. Con ello, si
-- se equivocó, la administración los separa y cada uno recupera lo suyo. Vacío si nadie lo ha reclamado.
ALTER TABLE score_tracker_players ADD COLUMN guest_before jsonb;
