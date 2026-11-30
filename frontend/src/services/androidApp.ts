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

function launchedAsStandalone(): boolean {
  return (
    /Android/i.test(navigator.userAgent) &&
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches)
  );
}

export function rememberAndroidApp(): void {
  try {
    const fromQuery = new URLSearchParams(window.location.search).get('app') === 'android';
    const fromReferrer = document.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`);
    if (fromQuery || fromReferrer) {
      sessionStorage.setItem(STORAGE_KEY, '1');
      localStorage.setItem(STORAGE_KEY, '1');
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
