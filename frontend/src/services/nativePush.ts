/**
 * Avisos nativos de la app de Android de Google Play (desde la versión 11).
 *
 * Dentro de la app, los avisos web los muestra Chrome, que guarda su propia copia del permiso de
 * notificaciones y no se entera de que se han activado en los ajustes del móvil hasta que se
 * reinicia. Desde la versión 11 los muestra la propia app (Firebase Cloud Messaging), con el permiso
 * de Android al momento:
 *
 * - Al abrir la web, la app le dice en la URL cómo están los avisos (`?avisos=si|no|preguntar`) y su
 *   token de FCM (`#avisos-token=…`). La web los guarda y los quita de la URL.
 * - El token solo se acepta si la carga la ha hecho la app (referrer `android-app://…`); la app
 *   borra los valores que traiga un enlace antes de poner los suyos. Así nadie puede colar su token
 *   en la cuenta de otro con un enlace.
 * - Con la sesión iniciada, el token se registra en el servidor (`/push/native-devices`) cada vez
 *   que se abre la app, por si el servidor lo hubiera dado de baja, y se da de baja la suscripción
 *   web de Chrome de este móvil, para no recibir cada aviso dos veces.
 * - Para activarlos, la web abre la pantalla nativa `NativePushActivity`, que muestra el diálogo de
 *   Android o los ajustes y vuelve a la web por la app, con el estado nuevo en la URL.
 */
import {
  ANDROID_PACKAGE,
  androidAppVersion,
  isAndroidApp,
  openAndroidNotificationSettings,
} from './androidApp';
import { isApiError } from './apiError';
import { request } from './http';

/** Primera versión de la app (versionCode) con avisos nativos. */
export const NATIVE_PUSH_VERSION = 11;

const STATE_KEY = 'porrapp:avisos-nativos';
const TOKEN_KEY = 'porrapp:avisos-token';
const REGISTERED_KEY = 'porrapp:avisos-token-registrado';
const STATE_PARAM = 'avisos';
const TOKEN_PATTERN = /^#avisos-token=([A-Za-z0-9_:-]{20,4096})$/;
const RETURN_MARK = 'vuelta-avisos';

type NativeState = 'si' | 'no' | 'preguntar';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento se queda como en la web.
  }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Se vuelve de activar los avisos en la app: falta decir si el móvil ha quedado registrado. */
let activationPending = false;

export const isNativeActivationPending = () => activationPending;

export function settleNativeActivation(): void {
  activationPending = false;
}

function launchedByApp(): boolean {
  return document.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`);
}

/**
 * Antes de pintar: guarda lo que la app cuenta en la URL sobre los avisos y lo quita de ella.
 * @return el estado de los avisos si se vuelve de la pantalla nativa que los activa; si no, null
 */
export function captureNativePushLaunch(): NativeState | null {
  const url = new URL(window.location.href);
  const state = url.searchParams.get(STATE_PARAM);
  // La versión 11 de la app manda el fragmento codificado (`avisos-token%3D…%3A…`).
  const hash = safeDecode(url.hash);
  const token = TOKEN_PATTERN.exec(hash)?.[1] ?? null;
  const hadMark = url.searchParams.has(RETURN_MARK);
  if (state === null && token === null && !hadMark) return null;

  if (state === 'si' || state === 'no' || state === 'preguntar') write(STATE_KEY, state);
  if (token && launchedByApp()) write(TOKEN_KEY, token);

  url.searchParams.delete(STATE_PARAM);
  url.searchParams.delete(RETURN_MARK);
  if (TOKEN_PATTERN.test(hash)) url.hash = '';
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  const returned = hadMark && read(STATE_KEY) !== null ? nativeState() : null;
  activationPending = returned === 'si';
  return returned;
}

/** Si esta app de Android muestra los avisos ella misma (y no Chrome). */
export function nativePushActive(): boolean {
  return (
    isAndroidApp() && (androidAppVersion() ?? 0) >= NATIVE_PUSH_VERSION && read(STATE_KEY) !== null
  );
}

function nativeState(): NativeState {
  const state = read(STATE_KEY);
  return state === 'si' || state === 'no' ? state : 'preguntar';
}

/** El permiso de avisos de la app, con los mismos valores que el del navegador. */
export function nativePermission(): NotificationPermission {
  const state = nativeState();
  if (state === 'si') return 'granted';
  return state === 'no' ? 'denied' : 'default';
}

export function nativeToken(): string | null {
  const token = read(TOKEN_KEY);
  return token && /^[A-Za-z0-9_:-]{20,4096}$/.test(token) ? token : null;
}

/** El endpoint con el que el servidor guarda este móvil (para la prueba de avisos). */
export function nativeEndpoint(): string | null {
  const token = nativeToken();
  return token ? `fcm-token:${token}` : null;
}

/**
 * Abre la pantalla nativa que activa los avisos (diálogo de Android o ajustes). Al terminar, la app
 * vuelve a cargar esta página con el estado nuevo. Tiene que llamarse desde un toque.
 */
export function startNativePush(): void {
  const here = new URL(window.location.href);
  here.searchParams.delete(RETURN_MARK);
  const back = new URL(here.pathname + here.search, window.location.origin);
  // Una URL distinta de la abierta, para que la app la cargue de verdad al volver.
  back.searchParams.set(RETURN_MARK, Date.now().toString(36));
  const query = new URLSearchParams({ return: back.pathname + back.search });
  const fallback = `${window.location.origin}${here.pathname}${here.search}`;
  window.location.assign(
    `intent://avisos-nativos?${query.toString()}#Intent;scheme=porrapp-auth;package=${ANDROID_PACKAGE};` +
      `S.browser_fallback_url=${encodeURIComponent(fallback)};end`,
  );
}

/**
 * Lleva a activar los avisos en Android: con avisos nativos, a la pantalla de la app (diálogo o
 * ajustes); en versiones anteriores de la app, a sus ajustes de notificaciones.
 */
export function openAppNotificationSettings(): void {
  if (nativePushActive()) startNativePush();
  else openAndroidNotificationSettings();
}

/**
 * Guarda el token de este móvil en el servidor.
 * @return false si Google ya no admite el token: el servidor no lo guarda (responde 410) y este móvil
 *   no queda registrado hasta que la app traiga un token nuevo
 */
async function saveNativeDevice(token: string): Promise<boolean> {
  try {
    await request<void>('/push/native-devices', {
      method: 'POST',
      json: { token },
      fallbackError: 'No se pudieron activar los avisos',
    });
  } catch (err) {
    if (!isApiError(err, 410)) throw err;
    write(REGISTERED_KEY, null);
    return false;
  }
  write(REGISTERED_KEY, token);
  return true;
}

/**
 * Con los avisos activados en el móvil, registra su token en el servidor y da de baja la suscripción
 * web de Chrome, que repetiría cada aviso. Requiere sesión.
 *
 * El token se manda siempre, aunque este móvil ya lo hubiera registrado: el servidor da de baja un
 * dispositivo cuando Google le dice que el token ya no vale, y la web no se entera. Si solo se
 * mandara al cambiar, ese móvil se quedaría sin avisos para siempre con los avisos «activados».
 * Guardarlo dos veces no hace nada en el servidor.
 * @return si este móvil queda registrado; false también si Google ya no admite su token, y entonces
 *   se conserva la suscripción de Chrome, que es por donde le pueden llegar los avisos
 */
export async function syncNativeDevice(): Promise<boolean> {
  const token = nativeToken();
  if (nativeState() !== 'si' || !token) return false;
  if (!(await saveNativeDevice(token))) return false;
  await dropChromeSubscription();
  return true;
}

async function dropChromeSubscription(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    await request<void>('/push/subscriptions', {
      method: 'DELETE',
      json: { endpoint },
    }).catch(() => undefined);
  } catch {
    // Si no se puede, como mucho llegará algún aviso repetido hasta que el servidor la descarte.
  }
}

/** Evento de `window` cuando cambia el estado de los avisos de la app. */
export const NATIVE_PUSH_CHANGED = 'porrapp:avisos-nativos';

const PROBE_INTERVAL_MS = 600;
const PROBE_ATTEMPTS = 8;
const PROBE_MIN_GAP_MS = 5_000;
let lastProbe = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Al volver a la app, el código nativo no se ejecuta (se reanuda la ventana de Chrome) y la web no
 * sabe si se han cambiado los avisos en los ajustes del móvil. Se lo pregunta a la app a través del
 * servidor, con un mensaje silencioso de FCM, y si ha cambiado lo guarda y avisa con
 * {@link NATIVE_PUSH_CHANGED}. Requiere sesión y el móvil registrado.
 */
export async function recheckNativeState(): Promise<void> {
  const token = nativeToken();
  if (!nativePushActive() || !token || read(REGISTERED_KEY) !== token) return;
  if (Date.now() - lastProbe < PROBE_MIN_GAP_MS) return;
  lastProbe = Date.now();
  let probe: string;
  try {
    ({ probe } = await request<{ probe: string }>('/push/native-devices/probes', {
      method: 'POST',
      json: { token },
    }));
  } catch (err) {
    // El servidor ya no tiene este móvil (lo dio de baja al rechazarlo Google): se vuelve a registrar.
    if (isApiError(err, 404)) await saveNativeDevice(token);
    return;
  }
  for (let attempt = 0; attempt < PROBE_ATTEMPTS; attempt++) {
    await sleep(PROBE_INTERVAL_MS);
    const { enabled } = await request<{ enabled: boolean | null }>(
      `/push/native-devices/probes/${encodeURIComponent(probe)}`,
    );
    if (enabled === null) continue;
    const current = nativeState();
    const next: NativeState = enabled ? 'si' : current === 'si' ? 'no' : current;
    if (next !== current) {
      write(STATE_KEY, next);
      window.dispatchEvent(new Event(NATIVE_PUSH_CHANGED));
    }
    return;
  }
}

/** Comprueba los avisos de la app cada vez que se vuelve a ella. */
export function installNativePushRecheck(): void {
  const recheck = () => {
    if (document.visibilityState === 'visible') void recheckNativeState().catch(() => undefined);
  };
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('focus', recheck);
}

/**
 * Al cerrar sesión: este móvil deja de recibir los avisos de la cuenta. Se llama antes de borrar la
 * sesión, que la petición necesita.
 */
export function forgetNativeDevice(): void {
  const token = read(REGISTERED_KEY);
  write(REGISTERED_KEY, null);
  if (!token) return;
  void request<void>('/push/native-devices', { method: 'DELETE', json: { token } }).catch(
    () => undefined,
  );
}
