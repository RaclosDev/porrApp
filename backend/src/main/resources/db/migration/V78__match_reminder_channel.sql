-- Por dónde salió cada recordatorio de predicción: notificación o correo. Quien no tiene ningún
-- dispositivo que reciba avisos lo recibe por correo, y ese camino tiene un tope de uno al día por persona.
ALTER TABLE match_reminders_sent ADD COLUMN channel varchar(10) DEFAULT 'PUSH' NOT NULL;
