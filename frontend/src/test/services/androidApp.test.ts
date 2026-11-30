import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANDROID_PACKAGE, isAndroidApp, rememberAndroidApp } from '../../services/androidApp';

afterEach(() => {
  sessionStorage.clear();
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
