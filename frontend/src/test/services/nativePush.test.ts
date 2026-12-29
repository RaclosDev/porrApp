import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('../../services/http', () => ({ request: (...args: unknown[]) => request(...args) }));

import { ANDROID_PACKAGE, rememberAndroidApp } from '../../services/androidApp';
import { ApiError } from '../../services/apiError';
import {
  NATIVE_PUSH_CHANGED,
  NATIVE_PUSH_VERSION,
  captureNativePushLaunch,
  forgetNativeDevice,
  isNativeActivationPending,
  nativeEndpoint,
  nativePermission,
  nativePushActive,
  nativeToken,
  openAppNotificationSettings,
  recheckNativeState,
  settleNativeActivation,
  syncNativeDevice,
} from '../../services/nativePush';

const TOKEN = 'dXk3:APA91bFakeTokenForTests_0123456789-abcdef';

function fromApp(url: string, referrer = `android-app://${ANDROID_PACKAGE}/`) {
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
  window.history.replaceState(null, '', url);
  rememberAndroidApp();
  return captureNativePushLaunch();
}

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue(undefined);
});

afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('nativePush', () => {
  it('guarda el estado y el token que manda la app y los quita de la URL', () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);

    expect(nativePushActive()).toBe(true);
    expect(nativePermission()).toBe('granted');
    expect(nativeToken()).toBe(TOKEN);
    expect(nativeEndpoint()).toBe(`fcm-token:${TOKEN}`);
    expect(window.location.search).toBe(`?app=android&version=${NATIVE_PUSH_VERSION}`);
    expect(window.location.hash).toBe('');
  });

  it('acepta el token codificado que manda la versión 11 de la app', () => {
    fromApp(
      `/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token%3D${TOKEN.replace(':', '%3A')}`,
    );

    expect(nativeToken()).toBe(TOKEN);
    expect(window.location.hash).toBe('');
  });

  it('no acepta un token que no venga de la app', () => {
    fromApp(
      `/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`,
      'https://porrapp.app/liga/1',
    );

    expect(nativeToken()).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('las versiones anteriores de la app siguen con los avisos de Chrome', () => {
    fromApp('/?app=android&version=10&avisos=si');
    expect(nativePushActive()).toBe(false);
  });

  it('traduce el estado de Android al permiso de la web', () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=no`);
    expect(nativePermission()).toBe('denied');
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=preguntar`);
    expect(nativePermission()).toBe('default');
  });

  it('al volver de la pantalla nativa dice cómo han quedado los avisos', () => {
    expect(
      fromApp(`/liga/1?app=android&version=${NATIVE_PUSH_VERSION}&vuelta-avisos=abc&avisos=si`),
    ).toBe('si');
    // Falta registrar el móvil: el aviso de que están activados espera a eso.
    expect(isNativeActivationPending()).toBe(true);
    settleNativeActivation();
    expect(isNativeActivationPending()).toBe(false);
    expect(window.location.pathname + window.location.search).toBe(
      `/liga/1?app=android&version=${NATIVE_PUSH_VERSION}`,
    );
    expect(fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si`)).toBeNull();
  });

  it('registra el móvil y da de baja la suscripción de Chrome', async () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);
    const unsubscribe = vi.fn().mockResolvedValue(true);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue({
              endpoint: 'https://fcm.googleapis.com/fcm/send/x',
              unsubscribe,
            }),
          },
        }),
      },
    });

    await expect(syncNativeDevice()).resolves.toBe(true);

    const saves = request.mock.calls.filter(([path]) => path === '/push/native-devices');
    expect(saves).toHaveLength(1);
    expect(saves[0][1]).toMatchObject({ method: 'POST', json: { token: TOKEN } });
    expect(unsubscribe).toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith('/push/subscriptions', {
      method: 'DELETE',
      json: { endpoint: 'https://fcm.googleapis.com/fcm/send/x' },
    });
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('vuelve a mandar el token aunque ya lo hubiera registrado, por si el servidor lo dio de baja', async () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);
    await syncNativeDevice();
    request.mockClear();

    await expect(syncNativeDevice()).resolves.toBe(true);

    expect(request).toHaveBeenCalledWith(
      '/push/native-devices',
      expect.objectContaining({ method: 'POST', json: { token: TOKEN } }),
    );
  });

  it('si Google ya no admite el token, el móvil no queda registrado y conserva los avisos de Chrome', async () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);
    localStorage.setItem('porrapp:avisos-token-registrado', TOKEN);
    const getRegistration = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration },
    });
    request.mockRejectedValue(new ApiError(410, 'Google ya no admite el registro de este móvil.'));

    await expect(syncNativeDevice()).resolves.toBe(false);

    expect(localStorage.getItem('porrapp:avisos-token-registrado')).toBeNull();
    expect(getRegistration).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('un fallo de red al registrar el móvil se deja ver para reintentarlo', async () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);
    request.mockRejectedValue(new ApiError(0, 'Sin conexión'));

    await expect(syncNativeDevice()).rejects.toThrow('Sin conexión');
  });

  it('sin avisos activados en el móvil no registra nada', async () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=no#avisos-token=${TOKEN}`);
    await expect(syncNativeDevice()).resolves.toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it('al cerrar sesión da de baja el móvil registrado', async () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);
    await syncNativeDevice();
    request.mockClear();

    forgetNativeDevice();

    expect(request).toHaveBeenCalledWith('/push/native-devices', {
      method: 'DELETE',
      json: { token: TOKEN },
    });
  });

  it('activar los avisos abre la pantalla nativa con la ruta de vuelta', () => {
    fromApp(`/liga/1?app=android&version=${NATIVE_PUSH_VERSION}&avisos=no`);
    const assign = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      ...window.location,
      href: `https://porrapp.app/liga/1?app=android&version=${NATIVE_PUSH_VERSION}`,
      origin: 'https://porrapp.app',
      assign,
    } as Location);

    openAppNotificationSettings();

    const url = String(assign.mock.calls[0][0]);
    expect(url.startsWith('intent://avisos-nativos?return=')).toBe(true);
    expect(url).toContain(`package=${ANDROID_PACKAGE};`);
    const back = decodeURIComponent(/return=([^#]+)#/.exec(url)?.[1] ?? '');
    expect(back).toMatch(/^\/liga\/1\?app=android&version=11&vuelta-avisos=[a-z0-9]+$/);
  });

  it('al volver a la app pregunta por los avisos y avisa si han cambiado', async () => {
    vi.useFakeTimers();
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);
    localStorage.setItem('porrapp:avisos-token-registrado', TOKEN);
    request.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/push/native-devices/probes'
          ? { probe: 'p-1' }
          : path === '/push/native-devices/probes/p-1' && request.mock.calls.length > 2
            ? { enabled: false }
            : { enabled: null },
      ),
    );
    const changed = vi.fn();
    window.addEventListener(NATIVE_PUSH_CHANGED, changed);

    const done = recheckNativeState();
    await vi.advanceTimersByTimeAsync(3_000);
    await done;

    expect(request).toHaveBeenCalledWith('/push/native-devices/probes', {
      method: 'POST',
      json: { token: TOKEN },
    });
    expect(nativePermission()).toBe('denied');
    expect(changed).toHaveBeenCalledTimes(1);
    window.removeEventListener(NATIVE_PUSH_CHANGED, changed);
    vi.useRealTimers();
  });

  it('si el servidor ya no tiene el móvil, lo vuelve a registrar', async () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);
    localStorage.setItem('porrapp:avisos-token-registrado', TOKEN);
    // Deja pasar el intervalo mínimo entre consultas respecto al test anterior.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    request.mockImplementation((path: string) =>
      path === '/push/native-devices/probes'
        ? Promise.reject(new ApiError(404, 'Este móvil no tiene los avisos registrados.'))
        : Promise.resolve(undefined),
    );

    await recheckNativeState();

    expect(request).toHaveBeenCalledWith(
      '/push/native-devices',
      expect.objectContaining({ method: 'POST', json: { token: TOKEN } }),
    );
  });

  it('sin el móvil registrado no pregunta nada', async () => {
    fromApp(`/?app=android&version=${NATIVE_PUSH_VERSION}&avisos=si#avisos-token=${TOKEN}`);
    await recheckNativeState();
    expect(request).not.toHaveBeenCalled();
  });
});
