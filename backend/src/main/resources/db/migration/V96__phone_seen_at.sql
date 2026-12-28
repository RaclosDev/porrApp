-- Última vez que la cuenta entró desde un iPhone o iPad y desde un Android, para saber qué móvil usa. Nula si
-- nunca se ha visto. Las cuentas que ya existen parten de lo que se sabe por la app y por sus avisos.
ALTER TABLE app_users
    ADD COLUMN iphone_seen_at TIMESTAMPTZ,
    ADD COLUMN android_seen_at TIMESTAMPTZ;

UPDATE app_users u SET iphone_seen_at = s.seen_at
FROM (SELECT user_id, max(last_seen_at) AS seen_at FROM push_subscriptions
      WHERE endpoint LIKE 'https://web.push.apple.com/%' GROUP BY user_id) s
WHERE s.user_id = u.id;

UPDATE app_users u SET android_seen_at = greatest(u.android_app_seen_at, s.seen_at)
FROM (SELECT a.id, max(p.last_seen_at) AS seen_at FROM app_users a
      LEFT JOIN push_subscriptions p ON p.user_id = a.id AND p.endpoint LIKE 'fcm-token:%' GROUP BY a.id) s
WHERE s.id = u.id AND (u.android_app_seen_at IS NOT NULL OR s.seen_at IS NOT NULL);
