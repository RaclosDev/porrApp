import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function loadSplash() {
  vi.resetModules();
  return import('../../services/splash');
}

describe('pantalla de arranque', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app-splash"></div><div id="root"></div>';
  });

  afterEach(() => {
    document.body.innerHTML = '';
    delete document.documentElement.dataset.landing;
  });

  it('se retira con un fundido y desaparece del documento', async () => {
    const { hideSplash, isSplashVisible } = await loadSplash();
    const splash = document.getElementById('app-splash');
    expect(isSplashVisible()).toBe(true);

    hideSplash();

    // Deja de contar como visible al empezar a irse: las rutas ya pueden enseñar su esqueleto.
    expect(isSplashVisible()).toBe(false);
    await waitFor(() => expect(splash).toHaveClass('is-leaving'));
    await waitFor(() => expect(document.getElementById('app-splash')).toBeNull());
  });

  it('se puede pedir varias veces y sin pantalla de arranque no hace nada', async () => {
    const { hideSplash, isSplashVisible } = await loadSplash();
    hideSplash();
    hideSplash();
    await waitFor(() => expect(document.getElementById('app-splash')).toBeNull());

    expect(() => hideSplash()).not.toThrow();
    expect(isSplashVisible()).toBe(false);
  });

  it('avisa a las animaciones de entrada cuando la pantalla empieza a irse', async () => {
    const { hideSplash } = await loadSplash();
    const { useSplashGone } = await import('../../hooks/useSplashGone');
    const { result } = renderHook(() => useSplashGone());
    expect(result.current).toBe(false);

    act(() => hideSplash());

    await waitFor(() => expect(result.current).toBe(true));
  });

  describe('con la portada prerenderizada', () => {
    const PRERENDER =
      '<div id="app-splash"></div><div id="landing-prerender"><h1>Portada</h1></div>' +
      '<div id="root"><img alt=""></div>';

    it('la cambia por la app en un fotograma y quita también la pantalla de arranque', async () => {
      document.body.innerHTML = PRERENDER;
      document.documentElement.dataset.landing = '';
      const { hideSplash, isSplashGone } = await loadSplash();
      // Las animaciones de carga se dan por hechas: la app tiene que salir igual que la portada.
      expect(isSplashGone()).toBe(true);

      hideSplash();

      await waitFor(() => expect(document.getElementById('landing-prerender')).toBeNull());
      expect(document.getElementById('app-splash')).toBeNull();
      expect('landing' in document.documentElement.dataset).toBe(false);
    });

    it('en las demás páginas la quita sin tocar el fundido de la pantalla de arranque', async () => {
      document.body.innerHTML = PRERENDER;
      const { hideSplash, isSplashGone } = await loadSplash();
      expect(isSplashGone()).toBe(false);

      hideSplash();

      expect(document.getElementById('landing-prerender')).toBeNull();
      await waitFor(() => expect(document.getElementById('app-splash')).toHaveClass('is-leaving'));
    });
  });
});
