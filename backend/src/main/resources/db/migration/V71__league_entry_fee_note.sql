-- Importe de la cuota y cómo pagarla («5 € por Bizum a Olga»), que antes había que escribir en las
-- normas de la liga. Nula si la liga no lo ha indicado.
ALTER TABLE leagues
    ADD COLUMN entry_fee_note VARCHAR(80);
