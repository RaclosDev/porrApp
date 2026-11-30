/**
 * Detecta si la web se abre dentro de la app de Android de Google Play (una Trusted Web Activity).
 *
 * Google Play exige su propio sistema de cobro para pagos digitales dentro de la app, así que ahí
 * se ocultan las donaciones y los precios de los planes. La app abre `/?app=android` y Chrome
 * pone `android-app://<paquete>` como referrer, pero solo en la primera carga: se guarda en
 * `sessionStorage` para el resto de la visita. No vale `localStorage`, que la app comparte con
 * Chrome y marcaría también el navegador.
 */
export const ANDROID_PACKAGE = 'app.porrapp.twa';
const STORAGE_KEY = 'porrapp:android-app';

export function rememberAndroidApp(): void {
  try {
    const fromQuery = new URLSearchParams(window.location.search).get('app') === 'android';
    const fromReferrer = document.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`);
    if (fromQuery || fromReferrer) sessionStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Sin sessionStorage (modo privado estricto) se queda como en la web.
  }
}

export function isAndroidApp(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
