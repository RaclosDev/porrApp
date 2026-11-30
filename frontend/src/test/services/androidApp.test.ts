import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANDROID_PACKAGE, isAndroidApp, rememberAndroidApp } from '../../services/androidApp';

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
});
