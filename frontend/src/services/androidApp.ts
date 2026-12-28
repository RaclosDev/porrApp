/**
 * Detecta si la web se abre dentro de la app de Android de Google Play (una Trusted Web Activity).
 *
 * Google Play exige su propio sistema de cobro para pagos digitales dentro de la app, así que ahí
 * se ocultan las donaciones y los precios de los planes. La app abre `/?app=android` y Chrome
 * pone `android-app://<paquete>` como referrer, pero solo en la primera carga: se guarda en
 * `sessionStorage` para el resto de la visita.
 *
 * Una ventana nueva de la app (al tocar un aviso o un enlace de invitación) no trae ninguna de las
 * dos señales. Por eso también se recuerda en `localStorage`, que la app comparte con Chrome, y
 * solo cuenta si la página va a pantalla completa (`display-mode: standalone`) en Android: una
 * pestaña normal de Chrome no lo cumple. La única ventana que se confunde es la de la web
 * instalada desde Chrome en el mismo móvil, donde tampoco sobra quitar los pagos.
 */
export const ANDROID_PACKAGE = 'app.porrapp.twa';
const STORAGE_KEY = 'porrapp:android-app';
const VERSION_KEY = 'porrapp:android-app-version';

/**
 * Última versión de la app (versionCode) aprobada en Google Play. Se sube al publicar cada versión,
 * cuando Google la aprueba: las que estén por debajo verán el aviso para actualizar.
 */
export const LATEST_ANDROID_VERSION = 15;

function launchedAsStandalone(): boolean {
  return (
    /Android/i.test(navigator.userAgent) &&
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches)
  );
}

export function rememberAndroidApp(): void {
  try {
    const query = new URLSearchParams(window.location.search);
    const fromQuery = query.get('app') === 'android';
    const fromReferrer = document.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`);
    if (fromQuery || fromReferrer) {
      sessionStorage.setItem(STORAGE_KEY, '1');
      localStorage.setItem(STORAGE_KEY, '1');
    }
    // Desde la versión 9, la app abre la web con su número de versión (versionCode).
    const version = Number(query.get('version'));
    if (fromQuery && Number.isInteger(version) && version > 0) {
      localStorage.setItem(VERSION_KEY, String(version));
    }
  } catch {
    // Sin almacenamiento (modo privado estricto) se queda como en la web.
  }
}

export function isAndroidApp(): boolean {
  try {
    if (sessionStorage.getItem(STORAGE_KEY) === '1') return true;
    return localStorage.getItem(STORAGE_KEY) === '1' && launchedAsStandalone();
  } catch {
    return false;
  }
}

const SETTINGS_FALLBACK = 'avisos-ajustes=no-disponible';

/** Cómo llegar a mano a los ajustes de notificaciones de la app. */
export const ANDROID_NOTIFICATION_STEPS =
  'Abre los Ajustes del móvil → Aplicaciones → PorrApp → Notificaciones y actívalas.';

/**
 * Abre los ajustes de notificaciones de PorrApp en Android (la pantalla nativa
 * `NotificationSettingsActivity`). Con las notificaciones desactivadas, la web ya no puede pedir el
 * permiso otra vez: solo se activan desde ahí. Las versiones de la app sin esa pantalla vuelven con
 * `#avisos-ajustes=no-disponible` y se explica el camino a mano. Tiene que llamarse desde un toque.
 * Ojo: Chrome guarda su copia del permiso de la app y no la relee hasta que se reinicia; ni
 * reabrir la app ni una sesión nueva lo actualizan (probado en Chrome 158, 2026-11-30).
 */
export function openAndroidNotificationSettings(): void {
  const here = window.location.pathname + window.location.search;
  const fallback = `${window.location.origin}${here}#${SETTINGS_FALLBACK}`;
  window.location.assign(
    `intent://avisos#Intent;scheme=porrapp-auth;package=${ANDROID_PACKAGE};` +
      `S.browser_fallback_url=${encodeURIComponent(fallback)};end`,
  );
}

/**
 * Si la app no ha podido abrir sus ajustes, quita la marca de la URL y devuelve `true` para que se
 * expliquen los pasos a mano.
 */
export function takeNotificationSettingsFallback(): boolean {
  if (window.location.hash !== `#${SETTINGS_FALLBACK}`) return false;
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + window.location.search,
  );
  return true;
}

/**
 * Versión de la app instalada (versionCode), o `null` si no se sabe: las versiones anteriores a la
 * 9 no la mandan.
 */
export function androidAppVersion(): number | null {
  try {
    const version = Number(localStorage.getItem(VERSION_KEY));
    return Number.isInteger(version) && version > 0 ? version : null;
  } catch {
    return null;
  }
}

/** Si la app instalada es más antigua que la última publicada en Google Play. */
export function androidAppOutdated(): boolean {
  if (!isAndroidApp()) return false;
  const version = androidAppVersion();
  return version !== null && version < LATEST_ANDROID_VERSION;
}

/** Abre la ficha de PorrApp en la app de Google Play (o en la web de Play si no está). */
export function openAndroidStoreListing(): void {
  const web = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
  window.location.assign(
    `intent://details?id=${ANDROID_PACKAGE}#Intent;scheme=market;package=com.android.vending;` +
      `S.browser_fallback_url=${encodeURIComponent(web)};end`,
  );
}

const REPORTED_KEY = 'porrapp:android-app-version-enviada';

/**
 * Con la sesión iniciada en la app, apunta en la cuenta qué versión de la app usa, para saber quién
 * la tiene y quién no la ha actualizado. Una vez por visita, cuenta, versión y día: el servidor sabe
 * así quién la ha abierto hoy, también si la app seguía en segundo plano desde ayer.
 */
export function reportAndroidAppVersion(
  userId: string,
  send: (version: number) => Promise<unknown>,
): void {
  const version = androidAppVersion();
  if (!isAndroidApp() || version === null) return;
  const mark = `${userId}:${version}:${new Date().toDateString()}`;
  try {
    if (sessionStorage.getItem(REPORTED_KEY) === mark) return;
    sessionStorage.setItem(REPORTED_KEY, mark);
  } catch {
    return;
  }
  void send(version).catch(() => {
    try {
      sessionStorage.removeItem(REPORTED_KEY);
    } catch {
      // Se volverá a intentar en la próxima visita.
    }
  });
}
