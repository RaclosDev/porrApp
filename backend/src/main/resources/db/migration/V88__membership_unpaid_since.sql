-- Cuándo dejó de estar pagado quien ya lo estaba: en los premios sigue contando en los pagos que ya habían acabado.
-- Vacío en quien está pagado o no ha pagado nunca.
ALTER TABLE memberships ADD COLUMN unpaid_since TIMESTAMP WITH TIME ZONE;
