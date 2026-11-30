-- Versión (versionCode) de la app de Android de Google Play con la que se abrió la cuenta por última
-- vez, para saber quién tiene la app y si está al día. Nula si nunca se ha abierto desde la app.
ALTER TABLE app_users
    ADD COLUMN android_app_version INTEGER CHECK (android_app_version > 0),
    ADD COLUMN android_app_seen_at TIMESTAMPTZ;
