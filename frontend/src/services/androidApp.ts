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
