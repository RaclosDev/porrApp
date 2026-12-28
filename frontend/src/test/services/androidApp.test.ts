import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANDROID_PACKAGE,
  LATEST_ANDROID_VERSION,
  androidAppOutdated,
  androidAppVersion,
  isAndroidApp,
  openAndroidNotificationSettings,
  rememberAndroidApp,
  reportAndroidAppVersion,
  takeNotificationSettingsFallback,
} from '../../services/androidApp';

function standalone(android = true) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    android ? 'Mozilla/5.0 (Linux; Android 14) Chrome/130' : 'Mozilla/5.0 (Windows NT 10.0)',
  );
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) => ({ matches: query === '(display-mode: standalone)' }) as MediaQueryList,
  );
}

afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('androidApp', () => {
  it('en la web normal no se marca como app de Android', () => {
    rememberAndroidApp();
    expect(isAndroidApp()).toBe(false);
  });

  it('la dirección de arranque de la app la marca para toda la visita', () => {
    window.history.replaceState(null, '', '/?app=android');
    rememberAndroidApp();
    window.history.replaceState(null, '', '/liga/1');
    rememberAndroidApp();
    expect(isAndroidApp()).toBe(true);
  });

  it('el referrer de la app también la marca', () => {
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(`android-app://${ANDROID_PACKAGE}/`);
    rememberAndroidApp();
    expect(isAndroidApp()).toBe(true);
  });

  it('una ventana nueva de la app (un aviso) sigue siendo la app', () => {
    window.history.replaceState(null, '', '/?app=android');
    rememberAndroidApp();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/liga/1');
    standalone();
    expect(isAndroidApp()).toBe(true);
  });

  it('una pestaña normal de Chrome no hereda la marca de la app', () => {
    window.history.replaceState(null, '', '/?app=android');
    rememberAndroidApp();
    sessionStorage.clear();
    expect(isAndroidApp()).toBe(false);
  });

  it('fuera de Android la marca guardada no cuenta', () => {
    localStorage.setItem('porrapp:android-app', '1');
    standalone(false);
    expect(isAndroidApp()).toBe(false);
  });

  it('sin sessionStorage se comporta como la web', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    window.history.replaceState(null, '', '/?app=android');
    expect(() => rememberAndroidApp()).not.toThrow();
    expect(isAndroidApp()).toBe(false);
  });

  it('abre los ajustes de notificaciones de la app con la web como plan B', () => {
    window.history.replaceState(null, '', '/mis-ligas?app=android');
    const assign = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      ...window.location,
      pathname: '/mis-ligas',
      search: '?app=android',
      origin: 'https://porrapp.app',
      assign,
    } as Location);

    openAndroidNotificationSettings();

    const url = String(assign.mock.calls[0][0]);
    expect(url.startsWith('intent://avisos#Intent;scheme=porrapp-auth;')).toBe(true);
    expect(url).toContain(`package=${ANDROID_PACKAGE};`);
    const fallback = /S\.browser_fallback_url=([^;]+);/.exec(url)?.[1];
    expect(decodeURIComponent(fallback ?? '')).toBe(
      'https://porrapp.app/mis-ligas?app=android#avisos-ajustes=no-disponible',
    );
  });

  it('recoge la vuelta de una versión sin la pantalla de ajustes y limpia la URL', () => {
    window.history.replaceState(null, '', '/mis-ligas#avisos-ajustes=no-disponible');
    expect(takeNotificationSettingsFallback()).toBe(true);
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/mis-ligas');
    expect(takeNotificationSettingsFallback()).toBe(false);
  });

  it('recuerda la versión de la app que manda en la URL y avisa si está atrasada', () => {
    window.history.replaceState(null, '', `/?app=android&version=${LATEST_ANDROID_VERSION - 1}`);
    rememberAndroidApp();
    expect(androidAppVersion()).toBe(LATEST_ANDROID_VERSION - 1);
    expect(androidAppOutdated()).toBe(true);

    window.history.replaceState(null, '', `/?app=android&version=${LATEST_ANDROID_VERSION}`);
    rememberAndroidApp();
    expect(androidAppOutdated()).toBe(false);
  });

  it('sin versión (apps anteriores a la 9) o fuera de la app no avisa', () => {
    window.history.replaceState(null, '', '/?app=android');
    rememberAndroidApp();
    expect(androidAppVersion()).toBeNull();
    expect(androidAppOutdated()).toBe(false);

    // Una versión en la URL de la web normal no cuenta.
    sessionStorage.clear();
    localStorage.clear();
    window.history.replaceState(null, '', '/?version=1');
    rememberAndroidApp();
    expect(androidAppVersion()).toBeNull();
  });

  it('apunta en la cuenta la versión de la app una vez por visita', () => {
    window.history.replaceState(null, '', '/?app=android&version=12');
    rememberAndroidApp();
    const send = vi.fn().mockResolvedValue(undefined);

    reportAndroidAppVersion('7', send);
    reportAndroidAppVersion('7', send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(12);

    reportAndroidAppVersion('8', send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('la apunta otra vez al día siguiente, aunque la app siga abierta', () => {
    window.history.replaceState(null, '', '/?app=android&version=15');
    rememberAndroidApp();
    const send = vi.fn().mockResolvedValue(undefined);
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 22) });
    try {
      reportAndroidAppVersion('7', send);
      vi.setSystemTime(new Date(2026, 11, 29, 9));
      reportAndroidAppVersion('7', send);
      reportAndroidAppVersion('7', send);
    } finally {
      vi.useRealTimers();
    }
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('si no se ha podido apuntar, lo reintenta en la siguiente ocasión', async () => {
    window.history.replaceState(null, '', '/?app=android&version=12');
    rememberAndroidApp();
    const send = vi.fn().mockRejectedValueOnce(new Error('sin red')).mockResolvedValue(undefined);

    reportAndroidAppVersion('7', send);
    await vi.waitFor(() =>
      expect(sessionStorage.getItem('porrapp:android-app-version-enviada')).toBeNull(),
    );
    reportAndroidAppVersion('7', send);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('en la web o sin versión conocida no apunta nada', () => {
    const send = vi.fn();
    reportAndroidAppVersion('7', send);
    window.history.replaceState(null, '', '/?app=android');
    rememberAndroidApp();
    reportAndroidAppVersion('7', send);
    expect(send).not.toHaveBeenCalled();
  });
});
