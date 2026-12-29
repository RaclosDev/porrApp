import { savePushSubscription, sendTestPush } from './api';
import { isApiError } from './apiError';
import {
  forgetNativeDevice,
  nativeEndpoint,
  nativePermission,
  nativePushActive,
  startNativePush,
  syncNativeDevice,
} from './nativePush';

/** El navegador puede recibir avisos push (en iOS, solo con la app añadida a la pantalla de inicio). */
function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS se presenta como Mac con pantalla táctil.
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** En iPhone y iPad los avisos solo funcionan desde la app instalada en la pantalla de inicio. */
export function needsIosInstall(): boolean {
  return isIos() && !isStandalone();
}

/**
 * Qué hace la campana de la cabecera al pulsarla: mostrar los últimos avisos, activarlos, explicar
 * que en iPhone hay que instalar antes la app o que el navegador los tiene bloqueados.
 * null: este navegador no admite avisos y la campana no se muestra.
 */
export type BellAction = 'recent' | 'enable' | 'install-first' | 'blocked';

export function bellAction(accountEnabled: boolean): BellAction | null {
  if (needsIosInstall()) return 'install-first';
  const permission = notificationPermission();
  if (permission === 'unsupported') return null;
  if (permission === 'denied') return 'blocked';
  return permission === 'granted' && accountEnabled ? 'recent' : 'enable';
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  // En la app de Android con avisos nativos manda el permiso de Android, no el de Chrome.
  if (nativePushActive()) return nativePermission();
  return isPushSupported() ? Notification.permission : 'unsupported';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(subscription: PushSubscription, publicKey: string): boolean {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  const expected = keyBytes(publicKey);
  const actual = new Uint8Array(current);
  return actual.length === expected.length && actual.every((b, i) => b === expected[i]);
}

/**
 * El navegador no logra registrarse en su servicio push (AbortError «push service error»): suele ser
 * Brave sin «Usar servicios de Google para mensajería push», o una red, VPN o bloqueador que corta FCM.
 */
export const PUSH_SERVICE_UNAVAILABLE =
  'Tu navegador no ha podido conectar con su servicio de notificaciones. En Brave, activa «Usar servicios de Google para mensajería push» en brave://settings/privacy; si no, prueba sin VPN ni bloqueadores o con otro navegador.';

const SUBSCRIBE_DEADLINE_MS = 20_000;
/** Lo que se espera a que el dispositivo quede registrado antes de seguir en segundo plano. */
const ENABLE_GRACE_MS = 4_000;

/** La promesa, o un error con `message` si no termina en `ms`. */
function withDeadline<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function subscribe(
  registration: ServiceWorkerRegistration,
  publicKey: string,
): Promise<PushSubscription> {
  try {
    // En iPhone el alta en el servicio de Apple puede no contestar nunca: se corta con un aviso.
    return await withDeadline(
      registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      }),
      SUBSCRIBE_DEADLINE_MS,
      'El móvil no ha terminado de activar las notificaciones. Cierra la app, ábrela otra vez y vuelve a intentarlo.',
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(PUSH_SERVICE_UNAVAILABLE);
    }
    throw err;
  }
}

/** Suscribe este dispositivo (si hace falta) y lo registra en el servidor. Requiere permiso concedido. */
export async function syncPushSubscription(publicKey: string): Promise<void> {
  // ready no rechaza si el service worker no llega a activarse.
  const registration = await withDeadline(
    navigator.serviceWorker.ready,
    15_000,
    'No se ha podido preparar las notificaciones. Recarga la app y vuelve a intentarlo.',
  );
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription, publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await subscribe(registration, publicKey);
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Suscripción push incompleta');
  }
  await savePushSubscription({
    endpoint: json.endpoint,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
  });
}

/**
 * Con el permiso ya dado, deja este dispositivo registrado en el servidor por la vía que le toca. Se
 * llama cada vez que se abre la app: si el servidor lo hubiera dado de baja, vuelve a quedar apuntado.
 *
 * En la app de Android es el registro nativo. Si la app no ha dado su token (Firebase aún no ha
 * contestado) o Google ya no lo admite, el móvil se queda con los avisos de Chrome en vez de sin
 * ninguno: cuando llegue un token que valga, el registro nativo da de baja la suscripción de Chrome.
 * @return si ha quedado registrado: sin token ni permiso de Chrome no llegaría ningún aviso
 */
export async function syncThisDevice(publicKey: string): Promise<boolean> {
  if (nativePushActive()) {
    if (await syncNativeDevice()) return true;
    if (
      nativePermission() !== 'granted' ||
      !isPushSupported() ||
      Notification.permission !== 'granted'
    )
      return false;
  }
  await syncPushSubscription(publicKey);
  return true;
}

/**
 * Pide permiso y suscribe el dispositivo. @return si quedan activados los avisos
 *
 * Con el permiso dado, registrar el dispositivo puede tardar: recién instalada la app, el service
 * worker no está activo hasta que termina de guardar sus archivos. Pasado un momento no se hace
 * esperar más: el registro sigue en segundo plano y, si falla, lo reintenta la resincronización del
 * arranque (`PushReminderPrompt`). Con `wait`, se espera hasta el final (para probar un aviso).
 */
export async function enablePush(
  publicKey: string,
  { wait = false }: { wait?: boolean } = {},
): Promise<boolean> {
  if (nativePushActive()) {
    if (nativePermission() === 'granted' && (await syncNativeDevice())) return true;
    // La app pide el permiso (o abre sus ajustes) y vuelve a cargar la página con el resultado.
    startNativePush();
    return new Promise<boolean>(() => {});
  }
  if (!isPushSupported()) return false;
  const permission =
    Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission;
  if (permission !== 'granted') return false;
  const registered = syncPushSubscription(publicKey);
  if (wait) {
    await registered;
    return true;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = Symbol('pending');
  const outcome = await Promise.race([
    registered,
    new Promise<typeof pending>((resolve) => {
      timer = setTimeout(() => resolve(pending), ENABLE_GRACE_MS);
    }),
  ]).finally(() => clearTimeout(timer));
  // Sigue por su cuenta: un fallo tardío no debe quedar como promesa rechazada sin dueño.
  if (outcome === pending) registered.catch(() => {});
  return true;
}

/** Prueba el envío desde el servidor al dispositivo que está usando esta cuenta. */
export async function testPush(publicKey: string): Promise<void> {
  if (nativePushActive()) {
    const endpoint = nativeEndpoint();
    if (!(await enablePush(publicKey)) || !endpoint) {
      throw new Error('Para probar los avisos, permite las notificaciones en este dispositivo.');
    }
    await sendTestPush(endpoint);
    return;
  }
  if (!(await enablePush(publicKey, { wait: true }))) {
    throw new Error('Para probar los avisos, permite las notificaciones en este dispositivo.');
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) throw new Error('Activa primero los avisos en este dispositivo.');
  try {
    await sendTestPush(subscription.endpoint);
  } catch (err) {
    // Un endpoint dado de baja por el proveedor no se recupera volviendo a guardarlo en el servidor.
    if (isApiError(err, 410)) await subscription.unsubscribe();
    throw err;
  }
}

/**
 * Da de baja este dispositivo al cerrar sesión, para que el siguiente usuario no reciba los avisos.
 * No necesita sesión: el servicio push responderá 410 y el servidor borrará la suscripción.
 */
export async function unsubscribeThisDevice(): Promise<void> {
  // Con la sesión todavía puesta: la app de Android no tiene un servicio push que avise de la baja.
  forgetNativeDevice();
  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  await subscription?.unsubscribe();
}
