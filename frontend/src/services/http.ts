/**
 * Transporte HTTP del backend y sesión. Todas las llamadas pasan por {@link request}, que añade el
 * access token, lo renueva una vez si el servidor responde 401 y convierte los errores en
 * excepciones con el mensaje del servidor. Los endpoints viven en `endpoints/`.
 */
import type { LoginResponse } from '../types/api';
import type { BrowserOptions } from '../utils/webauthn';
import {
  ApiError,
  NETWORK_ERROR_MESSAGE,
  TIMEOUT_ERROR_MESSAGE,
  UNREACHABLE_ERROR_MESSAGE,
} from './apiError';
import { MISSING_ROUTE_MESSAGE, reloadForMissingRoute } from './chunkReload';
import { trackEvent } from './analytics';
import {
  hasStoredSession,
  LEGACY_TOKEN_KEY,
  SESSION_HINT_KEY,
  SESSION_REVISION_KEY,
} from './sessionHint';
import { deviceTimeZone } from '../utils/deviceTimeZone';
import { safeLocal } from './safeStorage';
import { noteServerDate } from './serverClock';

const API_BASE = '/api';

// --- Sesión ---
// El access token (JWT de 15 minutos) vive solo en memoria. Lo que mantiene la sesión es el
// refresh token, en una cookie HttpOnly que el navegador manda solo a /api/auth/session. En
// localStorage queda solo una marca, sin valor secreto, de que este dispositivo tiene sesión.

const SESSION_PATH = '/auth/session';

/** Resultado de recuperar la sesión al cargar la aplicación. */
export type SessionRestore = 'restored' | 'none' | 'unreachable' | 'superseded';

let accessToken: string | null = null;
let sessionRestore: Promise<SessionRestore> | null = null;
let restoring = false;
let pendingRefresh: { epoch: number; promise: Promise<string | null> } | null = null;
/** Cambia al sustituir la sesión; rotar su access token conserva la generación. */
let sessionEpoch = 0;
let boundRevision = safeLocal.getItem(SESSION_REVISION_KEY);
let localSessionQueue: Promise<void> | null = null;

function currentSession(epoch: number): boolean {
  return epoch === sessionEpoch && boundRevision === safeLocal.getItem(SESSION_REVISION_KEY);
}

function ensureSession(epoch: number): void {
  if (!currentSession(epoch))
    throw new ApiError(401, 'La sesión ha cambiado. Vuelve a intentarlo.');
}

function publishSessionChange(): void {
  boundRevision = crypto.randomUUID();
  safeLocal.setItem(SESSION_REVISION_KEY, boundRevision);
}

export function getAuthToken(): string | null {
  return accessToken;
}

export function setAuthToken(token: string | null): void {
  const changed = token !== accessToken;
  if (changed) sessionEpoch++;
  storeAuthToken(token);
  if (changed) publishSessionChange();
  else if (token === null) boundRevision = safeLocal.getItem(SESSION_REVISION_KEY);
}

let tokenListener: (() => void) | undefined;
/** Avisa en cuanto cambia el token: el canal en directo lo necesita para saber quién escucha. */
export const onAuthToken = (listener?: () => void) => {
  tokenListener = listener;
};

function storeAuthToken(token: string | null): void {
  accessToken = token;
  tokenListener?.();
  if (token) {
    safeLocal.setItem(SESSION_HINT_KEY, '1');
  } else {
    safeLocal.removeItem(SESSION_HINT_KEY);
  }
}

/**
 * Recupera la sesión al arrancar rotando el refresh token de la cookie. Las peticiones que
 * salgan mientras tanto esperan a que acabe.
 */
export function initSession(): Promise<SessionRestore> {
  restoring = true;
  sessionRestore = restoreSession().finally(() => {
    restoring = false;
  });
  return sessionRestore;
}

/** La recuperación lanzada por {@link initSession}, o null si no se ha lanzado. */
export function whenSessionRestored(): Promise<SessionRestore> | null {
  return sessionRestore;
}

async function restoreSession(): Promise<SessionRestore> {
  const epoch = sessionEpoch;
  // El JWT de antes de la v5 ya no se acepta: no se deja en localStorage.
  safeLocal.removeItem(LEGACY_TOKEN_KEY);
  if (!hasStoredSession()) return redeemHandoff(epoch);
  try {
    const refreshed = await refreshSession();
    if (!currentSession(epoch)) return 'superseded';
    return refreshed ? 'restored' : 'none';
  } catch {
    return currentSession(epoch) ? 'unreachable' : 'superseded';
  }
}

/** Ya se intentó canjear el traspaso de sesión en esta app instalada. */
const HANDOFF_CHECKED_KEY = 'session_handoff_checked';

/** App abierta desde la pantalla de inicio de un iPhone o iPad (`standalone` solo existe en iOS). */
function isIosHomeScreenApp(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Primera apertura de la app instalada en iPhone. iOS le copia las cookies de Safari pero no el
 * localStorage, así que aquí no hay marca de sesión. Si Safari dejó un código de traspaso en su
 * cookie ({@link prepareSessionHandoff}), se canjea por una sesión propia de la app. Un código
 * gastado o caducado solo deja la app sin sesión, como antes. Se intenta una vez por instalación.
 */
async function redeemHandoff(epoch: number): Promise<SessionRestore> {
  if (!isIosHomeScreenApp() || safeLocal.getItem(HANDOFF_CHECKED_KEY)) return 'none';
  redeemingHandoff = true;
  try {
    const token = await withSessionLock(async () => {
      const res = await send(`${SESSION_PATH}/handoff`, { method: 'POST' }, null);
      if (res.status !== 200 && res.status !== 401) throw new ApiError(res.status, 'handoff');
      safeLocal.setItem(HANDOFF_CHECKED_KEY, '1');
      if (res.status === 401 || !currentSession(epoch)) return null;
      const body = (await res.json()) as { token: string };
      storeAuthToken(body.token);
      return body.token;
    });
    if (!currentSession(epoch)) return 'superseded';
    return token ? 'restored' : 'none';
  } catch {
    return currentSession(epoch) ? 'unreachable' : 'superseded';
  } finally {
    redeemingHandoff = false;
  }
}

let redeemingHandoff = false;

/**
 * La app instalada está canjeando el traspaso de sesión al arrancar: aún no se sabe si hay cuenta,
 * así que no conviene enseñar la portada de visitante. Acaba cuando resuelve {@link initSession}.
 */
export function isRedeemingHandoff(): boolean {
  return redeemingHandoff;
}

/**
 * En Safari de iPhone, con sesión iniciada: el servidor deja en una cookie HttpOnly un código de un
 * solo uso que iOS copiará a la app al añadirla a la pantalla de inicio. Resuelve true si lo dejó.
 */
export async function prepareSessionHandoff(): Promise<boolean> {
  try {
    await request<unknown>('/auth/handoff', { method: 'POST' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Rota el refresh token y guarda el access token nuevo, uno a la vez por pestaña.
 * Resuelve null si la sesión ha terminado; falla si no se ha podido hablar con el servidor.
 */
function refreshSession(): Promise<string | null> {
  const epoch = sessionEpoch;
  if (!pendingRefresh || pendingRefresh.epoch !== epoch) {
    const promise = withSessionLock(async () => {
      if (!currentSession(epoch)) return null;
      const token = await requestSessionToken();
      if (!currentSession(epoch)) return null;
      storeAuthToken(token);
      return token;
    }).finally(() => {
      if (pendingRefresh?.epoch === epoch) pendingRefresh = null;
    });
    pendingRefresh = { epoch, promise };
  }
  return pendingRefresh.promise;
}

/**
 * Las pestañas comparten la cookie: si dos rotaran a la vez el mismo refresh token, la segunda
 * parecería una reutilización y el servidor cerraría la sesión. Web Locks las pone en fila.
 */
function withSessionLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) {
    return navigator.locks.request('porrapp-session', task);
  }
  const result = localSessionQueue ? localSessionQueue.then(task) : task();
  const settled = result.then(
    () => {},
    () => {},
  );
  localSessionQueue = settled;
  void settled.then(() => {
    if (localSessionQueue === settled) localSessionQueue = null;
  });
  return result;
}

/** POST a /api/auth/session/refresh: el access token nuevo, o null si la sesión ha terminado. */
async function requestSessionToken(): Promise<string | null> {
  const res = await send(
    `${SESSION_PATH}/refresh`,
    // Para que los avisos lleguen con la hora de este dispositivo.
    { method: 'POST', headers: { 'X-Time-Zone': deviceTimeZone() } },
    null,
  );
  if (res.status === 401) return null;
  if (!res.ok) throw new ApiError(res.status, defaultErrorMessage(res.status));
  const body = (await res.json()) as { token: string };
  return body.token;
}

/** Cierra la sesión de este dispositivo: olvida el token y revoca el refresh en el servidor. */
export function endSession(): Promise<void> {
  sessionEpoch++;
  storeAuthToken(null);
  safeLocal.removeItem(LEGACY_TOKEN_KEY);
  publishSessionChange();
  // Serializar también logout evita que un Set-Cookie anterior reabra la sesión.
  return withSessionLock(async () => {
    await fetch(`${API_BASE}${SESSION_PATH}/logout`, {
      method: 'POST',
      keepalive: true,
      signal: requestSignal(undefined, DEFAULT_TIMEOUT_MS),
    });
  }).catch(() => {});
}

/**
 * Token con el que repetir una petición rechazada con 401, o null si no hay sesión. Si la renovación
 * falla por un corte, sale ese error: decir que la sesión ha caducado sería falso.
 */
async function tokenAfter401(rejected: string | null, epoch: number): Promise<string | null> {
  if (!currentSession(epoch)) return null;
  const current = getAuthToken();
  // Otra petición ya lo renovó (o se cerró la sesión) mientras esta iba en camino.
  if (current !== rejected) return current;
  const token = await refreshSession();
  if (!token && currentSession(epoch)) window.dispatchEvent(new Event('auth-expired'));
  return token;
}

/** Mensaje para quien usa la app cuando el servidor falla sin explicar por qué. */
function defaultErrorMessage(status: number): string {
  if (status === 401) return 'Tu sesión ha caducado. Vuelve a iniciar sesión.';
  if (status === 403) return 'No tienes permiso para hacer esto.';
  if (status === 429) return 'Demasiados intentos seguidos. Espera un momento y vuelve a probar.';
  if (status >= 500)
    return 'El servidor no responde ahora mismo. Inténtalo de nuevo en un momento.';
  return `Error del servidor (${status})`;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Se envía como JSON. */
  json?: unknown;
  /** Se envía como multipart (el navegador pone el boundary). */
  form?: FormData;
  signal?: AbortSignal;
  /** Tiempo máximo de espera; por defecto {@link DEFAULT_TIMEOUT_MS}. */
  timeoutMs?: number;
  /** Mensaje si el servidor no explica el error; puede depender del código HTTP. */
  fallbackError?: string | ((status: number) => string | false);
  /** Cabeceras adicionales (p. ej. `Idempotency-Key`). */
  headers?: Record<string, string>;
  /** La petición sigue aunque se cierre la app. */
  keepalive?: boolean;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 60_000;

/** Señal que se aborta al agotarse el tiempo o cuando lo pide quien llama. */
function requestSignal(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal | undefined {
  if (typeof AbortSignal.timeout !== 'function') return signal;
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}

/** Una petición HTTP; los fallos de red y de tiempo se convierten en {@link ApiError}. */
async function send(
  path: string,
  options: RequestOptions,
  token: string | null,
): Promise<Response> {
  const {
    method = 'GET',
    json,
    form,
    signal,
    keepalive,
    timeoutMs = form ? UPLOAD_TIMEOUT_MS : DEFAULT_TIMEOUT_MS,
  } = options;
  const headers: Record<string, string> = { ...options.headers };
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
      signal: requestSignal(signal, timeoutMs),
      keepalive,
    });
    noteServerDate(res.headers?.get('date'));
    return res;
  } catch (err) {
    // Una cancelación pedida por quien llama (p. ej. TanStack Query) se propaga tal cual.
    if (signal?.aborted) throw err;
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new ApiError(0, TIMEOUT_ERROR_MESSAGE);
    }
    // Con red, lo que ha fallado es la conexión con el servidor: la petición pudo llegarle.
    throw new ApiError(
      0,
      navigator.onLine === false ? NETWORK_ERROR_MESSAGE : UNREACHABLE_ERROR_MESSAGE,
    );
  }
}

export async function request<T>(
  path: string,
  options: RequestOptions = {},
  waitForSession = true,
): Promise<T> {
  const epoch = sessionEpoch;
  if (waitForSession && sessionRestore) {
    const restored = await sessionRestore;
    // Se arrancó sin red y la sesión sigue por recuperar: sin ella, una liga privada contesta 404.
    if (restored === 'unreachable' && !getAuthToken() && hasStoredSession()) {
      await tokenAfter401(null, epoch);
    }
  }
  ensureSession(epoch);
  const sentToken = getAuthToken();
  let res = await send(path, options, sentToken);
  ensureSession(epoch);

  // Access token caducado: se renueva una vez y se repite la petición. En el login y en las rutas
  // de la cookie no, porque ahí un 401 (p. ej. una credencial de Google inválida) no es del token.
  if (
    res.status === 401 &&
    !path.startsWith('/auth/google/') &&
    !path.startsWith(`${SESSION_PATH}/`) &&
    (sentToken !== null || hasStoredSession())
  ) {
    const token = await tokenAfter401(sentToken, epoch);
    if (token && currentSession(epoch)) res = await send(path, options, token);
  }
  ensureSession(epoch);

  if (!res.ok) {
    const body = await res.json?.().catch(() => ({}));
    ensureSession(epoch);
    const { fallbackError } = options;
    // Una dirección que el servidor ya no tiene: esta pestaña es de antes del último despliegue.
    if (res.status === 404 && body?.error === MISSING_ROUTE_MESSAGE) reloadForMissingRoute();
    throw new ApiError(
      res.status,
      body?.error ||
        body?.message ||
        (typeof fallbackError === 'function' ? fallbackError(res.status) : fallbackError) ||
        defaultErrorMessage(res.status),
    );
  }
  const body = await readBody(res);
  ensureSession(epoch);
  return body as T;
}

/**
 * Cuerpo de una respuesta correcta. Un 204 o un 200 sin cuerpo (las acciones que no devuelven nada)
 * dan undefined en vez de fallar al leer un JSON vacío.
 */
async function readBody(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  if (typeof res.text !== 'function') return res.json();
  const text = await res.text();
  return text.trim() === '' ? undefined : JSON.parse(text);
}

export const query = (params: Record<string, string | number | null | undefined>): string => {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== null && v !== undefined && v !== '',
  );
  if (entries.length === 0) return '';
  return '?' + entries.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
};

export const imageForm = (blob: Blob): FormData => {
  const form = new FormData();
  form.append('file', blob, blob.type === 'image/png' ? 'image.png' : 'image.jpg');
  return form;
};

/** Inicia sesión con la credencial de Google y guarda el access token. */
export function loginWithGoogle(credential: string): Promise<LoginResponse> {
  return login('/auth/google/login', { credential }, 'Error al iniciar sesión con Google').then(
    tracked('acceso', 'google'),
  );
}

/** Inicia sesión con el ID token de «Iniciar sesión con Apple» y guarda el access token. */
export function loginWithApple(idToken: string, name?: string): Promise<LoginResponse> {
  return login('/auth/apple/login', { idToken, name }, 'Error al iniciar sesión con Apple').then(
    tracked('acceso', 'apple'),
  );
}

/** Respuesta al registrarse: la sesión, o que hay que escribir el código que llega al email. */
export type RegisterResult = LoginResponse | { verificationRequired: true };

/**
 * Empieza el registro con email y contraseña. Normalmente manda un código al email (y responde lo
 * mismo si ya hay cuenta); sin correo configurado en el servidor, crea la cuenta y guarda el token.
 */
export function registerWithPassword(email: string, password: string): Promise<RegisterResult> {
  return login<RegisterResult>(
    '/auth/password/register',
    { email, password },
    'No se ha podido crear la cuenta',
  ).then((result) => {
    // Sin código por correo la cuenta ya está creada; con código, cuenta al confirmarlo.
    if ('token' in result) trackEvent('registro', { metodo: 'email' });
    return result;
  });
}

/** Termina el registro con el código del correo y la misma contraseña, y guarda el access token. */
export function confirmRegistration(
  email: string,
  code: string,
  password: string,
): Promise<LoginResponse> {
  return login(
    '/auth/password/register/confirm',
    { email, code, password },
    'No se ha podido crear la cuenta',
  ).then(tracked('registro', 'email'));
}

/** Pide el enlace para cambiar la contraseña. Responde igual exista o no la cuenta. */
export function requestPasswordReset(email: string): Promise<{ message: string }> {
  return request(
    '/auth/password/reset-request',
    { method: 'POST', json: { email }, fallbackError: 'No se ha podido mandar el enlace' },
    false,
  );
}

/** Pone la contraseña nueva con el token del enlace del correo y guarda el access token. */
export function resetPassword(token: string, password: string): Promise<LoginResponse> {
  return login(
    '/auth/password/reset',
    { token, password },
    'No se ha podido cambiar la contraseña',
  );
}

/** Inicia sesión con email y contraseña y guarda el access token. */
export function loginWithPassword(email: string, password: string): Promise<LoginResponse> {
  return login('/auth/password/login', { email, password }, 'No se ha podido iniciar sesión').then(
    tracked('acceso', 'email'),
  );
}
/** Reto para entrar con una llave de acceso: el dispositivo ofrecerá las que tenga guardadas. */
export function startPasskeyLogin(): Promise<{ requestId: string; options: BrowserOptions }> {
  return request(
    '/auth/passkeys/login/options',
    { method: 'POST', fallbackError: 'No se pudo preparar el acceso con llave' },
    false,
  );
}

/** Inicia sesión con la firma de una llave de acceso y guarda el access token. */
export function loginWithPasskey(requestId: string, credential: unknown): Promise<LoginResponse> {
  return login(
    '/auth/passkeys/login',
    { requestId, credential },
    'No se ha podido entrar con esta llave de acceso',
  ).then(tracked('acceso', 'passkey'));
}

/** Anota el evento cuando la petición sale bien y devuelve la respuesta tal cual. */
function tracked<T>(event: 'registro' | 'acceso', metodo: string): (data: T) => T {
  return (data) => {
    trackEvent(event, { metodo });
    return data;
  };
}

async function login<T extends object = LoginResponse>(
  path: string,
  json: unknown,
  fallbackError: string,
): Promise<T> {
  const epoch = sessionEpoch;
  // La restauración necesita este mismo cerrojo: esperarla dentro lo bloquearía.
  if (restoring && sessionRestore) await sessionRestore;
  ensureSession(epoch);
  return withSessionLock(async () => {
    ensureSession(epoch);
    const data = await request<T>(path, { method: 'POST', json, fallbackError }, false);
    ensureSession(epoch);
    // El registro puede responder sin sesión (hay que escribir el código del correo).
    if ('token' in data && typeof data.token === 'string') setAuthToken(data.token);
    return data;
  });
}
