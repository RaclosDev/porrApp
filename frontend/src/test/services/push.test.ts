import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { savePushSubscription, sendTestPush } from '../../services/api';
import { ApiError } from '../../services/apiError';
import {
  bellAction,
  enablePush,
  PUSH_SERVICE_UNAVAILABLE,
  syncPushSubscription,
  syncThisDevice,
  unsubscribeThisDevice,
  testPush,
} from '../../services/push';
import { ANDROID_PACKAGE, rememberAndroidApp } from '../../services/androidApp';
import { NATIVE_PUSH_VERSION, captureNativePushLaunch } from '../../services/nativePush';

vi.mock('../../services/api', () => ({
  savePushSubscription: vi.fn(() => Promise.resolve()),
  sendTestPush: vi.fn(() => Promise.resolve()),
}));

// Clave pública P-256 de ejemplo (65 bytes en base64url).
const KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

function keyBytes(value: string) {
  const padded = value + '='.repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function fakeSubscription(endpoint: string, serverKey: Uint8Array = keyBytes(KEY)) {
  return {
    endpoint,
    options: { applicationServerKey: serverKey.buffer },
    toJSON: () => ({ endpoint, keys: { p256dh: 'p256', auth: 'auth' } }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  };
}

let current: ReturnType<typeof fakeSubscription> | null;
const pushManager = {
  getSubscription: vi.fn(() => Promise.resolve(current)),
  subscribe: vi.fn((options: PushSubscriptionOptionsInit) => {
    void options;
    current = fakeSubscription('https://fcm.googleapis.com/fcm/send/new');
    return Promise.resolve(current);
  }),
};
const requestPermission = vi.fn(() => Promise.resolve<NotificationPermission>('granted'));

it('tests the current browser endpoint after registering it', async () => {
  await testPush(KEY);
  expect(savePushSubscription).toHaveBeenCalled();
  expect(sendTestPush).toHaveBeenCalledWith('https://fcm.googleapis.com/fcm/send/new');
});

it('does not send a test when notification permission is denied', async () => {
  vi.stubGlobal('Notification', { permission: 'denied', requestPermission });
  await expect(testPush(KEY)).rejects.toThrow('permite las notificaciones');
  expect(sendTestPush).not.toHaveBeenCalled();
});

it('removes an expired browser subscription so the next activation can replace it', async () => {
  const expired = fakeSubscription('https://web.push.apple.com/expired');
  current = expired;
  vi.mocked(sendTestPush).mockRejectedValueOnce(new ApiError(410, 'Suscripción caducada'));
  await expect(testPush(KEY)).rejects.toThrow('Suscripción caducada');
  expect(expired.unsubscribe).toHaveBeenCalledOnce();
});

beforeEach(() => {
  current = null;
  const registration = { pushManager };
  vi.stubGlobal('PushManager', function PushManager() {});
  vi.stubGlobal('Notification', { permission: 'default', requestPermission });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      ready: Promise.resolve(registration),
      getRegistration: () => Promise.resolve(registration),
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('fails with a recoverable message if the service worker never becomes ready', async () => {
  vi.useFakeTimers();
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: new Promise<ServiceWorkerRegistration>(() => {}) },
  });
  const result = expect(syncPushSubscription(KEY)).rejects.toThrow('Recarga la app');
  await vi.advanceTimersByTimeAsync(15_000);
  await result;
  expect(savePushSubscription).not.toHaveBeenCalled();
  expect(pushManager.subscribe).not.toHaveBeenCalled();
});

it('con el permiso dado no hace esperar al registro: sigue en segundo plano y termina solo', async () => {
  vi.useFakeTimers();
  let activate!: (registration: unknown) => void;
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: new Promise((resolve) => (activate = resolve)) },
  });

  const enabled = enablePush(KEY);
  await vi.advanceTimersByTimeAsync(4_000);

  await expect(enabled).resolves.toBe(true);
  expect(savePushSubscription).not.toHaveBeenCalled();

  // El service worker termina de instalarse después: el dispositivo queda registrado igualmente.
  activate({ pushManager });
  await vi.advanceTimersByTimeAsync(0);
  expect(savePushSubscription).toHaveBeenCalledTimes(1);
});

it('si el registro en segundo plano falla tarde, no deja un error sin recoger', async () => {
  vi.useFakeTimers();
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: new Promise<ServiceWorkerRegistration>(() => {}) },
  });
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);

  await vi.advanceTimersByTimeAsync(0);
  const enabled = enablePush(KEY);
  await vi.advanceTimersByTimeAsync(4_000);
  await expect(enabled).resolves.toBe(true);
  await vi.advanceTimersByTimeAsync(15_000);

  process.off('unhandledRejection', unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

it('para probar un aviso sí espera a que el dispositivo quede registrado', async () => {
  vi.useFakeTimers();
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: new Promise<ServiceWorkerRegistration>(() => {}) },
  });

  const enabled = expect(enablePush(KEY, { wait: true })).rejects.toThrow('Recarga la app');
  await vi.advanceTimersByTimeAsync(15_000);
  await enabled;
});

it('corta el alta en el servicio de notificaciones si el móvil no contesta', async () => {
  vi.useFakeTimers();
  pushManager.subscribe.mockReturnValueOnce(new Promise(() => {}));

  const synced = expect(syncPushSubscription(KEY)).rejects.toThrow('ábrela otra vez');
  await vi.advanceTimersByTimeAsync(20_000);
  await synced;
  expect(savePushSubscription).not.toHaveBeenCalled();
});

it('asks for permission, subscribes with the server key and registers the device', async () => {
  await expect(enablePush(KEY)).resolves.toBe(true);

  expect(requestPermission).toHaveBeenCalled();
  const key = pushManager.subscribe.mock.calls[0][0].applicationServerKey as Uint8Array;
  expect(Array.from(key)).toEqual(Array.from(keyBytes(KEY)));
  expect(savePushSubscription).toHaveBeenCalledWith({
    endpoint: 'https://fcm.googleapis.com/fcm/send/new',
    p256dh: 'p256',
    auth: 'auth',
  });
});

it('does nothing when the user refuses', async () => {
  requestPermission.mockResolvedValueOnce('denied');

  await expect(enablePush(KEY)).resolves.toBe(false);
  expect(pushManager.subscribe).not.toHaveBeenCalled();
  expect(savePushSubscription).not.toHaveBeenCalled();
});

it('reuses the subscription and replaces one made with another server key', async () => {
  current = fakeSubscription('https://fcm.googleapis.com/fcm/send/old');
  await syncPushSubscription(KEY);
  expect(pushManager.subscribe).not.toHaveBeenCalled();
  expect(savePushSubscription).toHaveBeenLastCalledWith(
    expect.objectContaining({ endpoint: 'https://fcm.googleapis.com/fcm/send/old' }),
  );

  const stale = fakeSubscription('https://fcm.googleapis.com/fcm/send/stale', new Uint8Array(65));
  current = stale;
  await syncPushSubscription(KEY);
  expect(stale.unsubscribe).toHaveBeenCalled();
  expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
});

describe('registro del dispositivo al abrir la app', () => {
  /** Abre la web como la abre la app de Android, con los avisos activados en el móvil. */
  function openFromApp(fragment = '') {
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(`android-app://${ANDROID_PACKAGE}/`);
    window.history.replaceState(
      null,
      '',
      `/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si${fragment}`,
    );
    rememberAndroidApp();
    captureNativePushLaunch();
  }

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('en el navegador vuelve a guardar su suscripción', async () => {
    current = fakeSubscription('https://fcm.googleapis.com/fcm/send/old');
    await syncThisDevice(KEY);
    expect(savePushSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: 'https://fcm.googleapis.com/fcm/send/old' }),
    );
  });

  it('en la app de Android sin token se queda con los avisos de Chrome', async () => {
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission });
    openFromApp();

    await expect(syncThisDevice(KEY)).resolves.toBe(true);

    expect(savePushSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: 'https://fcm.googleapis.com/fcm/send/new' }),
    );
  });

  it('en la app de Android sin token no pide el permiso de Chrome si no lo tiene', async () => {
    openFromApp();

    await expect(syncThisDevice(KEY)).resolves.toBe(false);

    expect(requestPermission).not.toHaveBeenCalled();
    expect(savePushSubscription).not.toHaveBeenCalled();
  });
});

it('explains a browser push service failure instead of showing the raw error', async () => {
  pushManager.subscribe.mockRejectedValueOnce(
    new DOMException('Registration failed - push service error', 'AbortError'),
  );

  await expect(enablePush(KEY)).rejects.toThrow(PUSH_SERVICE_UNAVAILABLE);
  expect(savePushSubscription).not.toHaveBeenCalled();
});

it('unsubscribes the device on logout', async () => {
  const subscription = fakeSubscription('https://fcm.googleapis.com/fcm/send/ana');
  current = subscription;

  await unsubscribeThisDevice();

  expect(subscription.unsubscribe).toHaveBeenCalled();
});

describe('bell action', () => {
  const setPermission = (permission: NotificationPermission) =>
    vi.stubGlobal('Notification', { permission, requestPermission });

  it('opens the recent notifications only when this device and the account have them on', () => {
    setPermission('granted');
    expect(bellAction(true)).toBe('recent');
    expect(bellAction(false)).toBe('enable');
  });

  it('asks to enable them while the browser has not been asked', () => {
    setPermission('default');
    expect(bellAction(true)).toBe('enable');
  });

  it('explains a blocked browser and hides the bell without push support', () => {
    setPermission('denied');
    expect(bellAction(true)).toBe('blocked');

    Reflect.deleteProperty(window, 'PushManager');
    expect(bellAction(true)).toBeNull();
  });

  it('asks to install the app first on an iPhone browser tab', () => {
    const userAgent = vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      );
    try {
      expect(bellAction(true)).toBe('install-first');
    } finally {
      userAgent.mockRestore();
    }
  });
});
