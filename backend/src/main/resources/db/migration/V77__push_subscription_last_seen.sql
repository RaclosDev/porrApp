-- Última vez que el dispositivo volvió a registrarse (cada vez que se abre la app). Los que ya existen
-- cuentan desde hoy: no se sabe cuándo dieron señales por última vez.
ALTER TABLE push_subscriptions ADD COLUMN last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();
