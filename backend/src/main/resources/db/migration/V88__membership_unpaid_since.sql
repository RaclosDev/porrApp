-- Cuándo dejó de estar pagado quien ya lo estaba: en los premios sigue contando en los pagos que ya habían acabado.
-- Vacío en quien está pagado o no ha pagado nunca.
ALTER TABLE memberships ADD COLUMN unpaid_since TIMESTAMP WITH TIME ZONE;
-- Cuándo se marcó el pago y lo que ponía antes en unpaid_since: un pago quitado enseguida no vale para lo que ya había acabado.
ALTER TABLE memberships ADD COLUMN paid_since TIMESTAMP WITH TIME ZONE;
ALTER TABLE memberships ADD COLUMN unpaid_before TIMESTAMP WITH TIME ZONE;
