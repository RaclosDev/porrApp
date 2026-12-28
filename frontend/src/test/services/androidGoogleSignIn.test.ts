import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Module = typeof import('../../services/androidGoogleSignIn');

const NONCE_KEY = 'porrapp:android-google-nonce';

function base64Url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function idToken(payload: Record<string, unknown>): string {
  return `${base64Url('{"alg":"RS256"}')}.${base64Url(JSON.stringify(payload))}.firma`;
}

function storeNonce(nonce: string, at = Date.now()) {
  localStorage.setItem(NONCE_KEY, JSON.stringify({ nonce, at }));
}

const stops: Array<() => void> = [];

/** Cada prueba carga el módulo de cero: guarda en memoria el resultado pendiente. */
async function load(): Promise<Module> {
  vi.resetModules();
  const mod = await import('../../services/androidGoogleSignIn');
  return {
    ...mod,
    initAndroidGoogleSignIn: () => {
      const stop = mod.initAndroidGoogleSignIn();
      stops.push(stop);
      return stop;
    },
  };
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('androidGoogleSignIn', () => {
  it('solo se ofrece en las versiones de la app que lo anuncian', async () => {
    const mod = await load();
    sessionStorage.setItem('porrapp:android-app', '1');
    expect(mod.nativeGoogleSignInAvailable()).toBe(false);

    window.history.replaceState(null, '', '/?app=android&login=nativo');
    mod.initAndroidGoogleSignIn();
    expect(mod.nativeGoogleSignInAvailable()).toBe(true);

    // Fuera de la app (Chrome normal en el mismo móvil) no.
    sessionStorage.clear();
    expect(mod.nativeGoogleSignInAvailable()).toBe(false);
  });

  it('saca el token de la URL y lo acepta si lleva el nonce pedido', async () => {
    const mod = await load();
    storeNonce('nonce-de-esta-app-123');
    const token = idToken({ aud: 'web', nonce: 'nonce-de-esta-app-123' });
    window.history.replaceState(null, '', `/login?app=android#google-credential=${token}`);

    mod.initAndroidGoogleSignIn();

    expect(window.location.hash).toBe('');
    expect(window.location.pathname + window.location.search).toBe('/login?app=android');
    expect(mod.takeNativeGoogleResult()).toEqual({ credential: token });
    // Una sola vez, y el nonce no se reutiliza.
    expect(mod.takeNativeGoogleResult()).toBeNull();
    expect(localStorage.getItem(NONCE_KEY)).toBeNull();
  });

  it('descarta un token con otro nonce (un enlace de otra persona)', async () => {
    const mod = await load();
    storeNonce('nonce-de-esta-app-123');
    const token = idToken({ nonce: 'nonce-del-atacante-456' });
    window.history.replaceState(null, '', `/#google-credential=${token}`);

    mod.initAndroidGoogleSignIn();

    expect(window.location.hash).toBe('');
    expect(mod.takeNativeGoogleResult()).toEqual({ error: 'unexpected' });
  });

  it('descarta un token si no se había pedido o el nonce ha caducado', async () => {
    const token = idToken({ nonce: 'nonce-de-esta-app-123' });

    let mod = await load();
    window.history.replaceState(null, '', `/#google-credential=${token}`);
    mod.initAndroidGoogleSignIn();
    expect(mod.takeNativeGoogleResult()).toEqual({ error: 'unexpected' });

    mod = await load();
    storeNonce('nonce-de-esta-app-123', Date.now() - 11 * 60 * 1000);
    window.history.replaceState(null, '', `/#google-credential=${token}`);
    mod.initAndroidGoogleSignIn();
    expect(mod.takeNativeGoogleResult()).toEqual({ error: 'unexpected' });
  });

  it('no avisa si la app se reabre con el token de un acceso ya hecho', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
    const token = idToken({ nonce: 'nonce-de-esta-app-123' });
    const open = async () => {
      const mod = await load();
      window.history.replaceState(null, '', `/login#google-credential=${token}`);
      mod.initAndroidGoogleSignIn();
      expect(window.location.hash).toBe('');
      return mod.takeNativeGoogleResult();
    };
    storeNonce('nonce-de-esta-app-123');
    expect(await open()).toEqual({ credential: token });

    // Enseguida puede haber cortado el acceso a medias: se avisa.
    now.mockReturnValue(1_000_000_000 + 5_000);
    expect(await open()).toEqual({ error: 'unexpected' });

    // Más tarde es solo la URL vieja: ni entra, ni avisa, ni gasta una petición nueva.
    now.mockReturnValue(1_000_000_000 + 3 * 60 * 60 * 1000);
    storeNonce('nonce-de-otra-peticion-456');
    expect(await open()).toBeNull();
    expect(localStorage.getItem(NONCE_KEY)).toContain('nonce-de-otra-peticion-456');
  });

  it('quita la marca de vuelta de la URL, con resultado o sin él', async () => {
    let mod = await load();
    storeNonce('nonce-de-esta-app-123');
    const token = idToken({ nonce: 'nonce-de-esta-app-123' });
    window.history.replaceState(
      null,
      '',
      `/login?app=android&vuelta=nonce-de#google-credential=${token}`,
    );
    mod.initAndroidGoogleSignIn();
    expect(window.location.pathname + window.location.search).toBe('/login?app=android');
    expect(mod.takeNativeGoogleResult()).toEqual({ credential: token });

    mod = await load();
    window.history.replaceState(null, '', '/login?vuelta=nonce-de');
    mod.initAndroidGoogleSignIn();
    expect(window.location.pathname + window.location.search).toBe('/login');
    expect(mod.takeNativeGoogleResult()).toBeNull();
  });

  it('recoge los errores de la pantalla nativa', async () => {
    const mod = await load();
    window.history.replaceState(null, '', '/#google-error=unavailable');
    mod.initAndroidGoogleSignIn();
    expect(mod.takeNativeGoogleResult()).toEqual({ error: 'unavailable' });

    window.history.replaceState(null, '', '/#google-error=cualquier-cosa');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(mod.takeNativeGoogleResult()).toEqual({ error: 'failed' });
  });

  it('avisa cuando el resultado llega con la app ya abierta (solo cambia el fragmento)', async () => {
    const mod = await load();
    mod.initAndroidGoogleSignIn();
    const listener = vi.fn();
    const stop = mod.onNativeGoogleResult(listener);

    window.history.replaceState(null, '', '/login#google-error=failed');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('');

    stop();
    window.history.replaceState(null, '', '/login#google-error=failed');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('no toca otros fragmentos de la URL', async () => {
    const mod = await load();
    window.history.replaceState(null, '', '/aviso-legal#cookies');
    mod.initAndroidGoogleSignIn();
    expect(window.location.hash).toBe('#cookies');
    expect(mod.takeNativeGoogleResult()).toBeNull();
  });

  it('abre la pantalla nativa con el nonce, la ruta de vuelta y la web como plan B', async () => {
    const mod = await load();
    window.history.replaceState(null, '', '/login?redirect=%2Fcrear-liga');

    const url = mod.nativeGoogleSignInUrl('abc_DEF-123456789');

    expect(url).toMatch(/^intent:\/\/google\?/);
    expect(url).toContain('#Intent;scheme=porrapp-auth;package=app.porrapp.twa;');
    expect(url.endsWith(';end')).toBe(true);
    const query = new URLSearchParams(url.slice('intent://google?'.length, url.indexOf('#')));
    expect(query.get('nonce')).toBe('abc_DEF-123456789');
    // La vuelta lleva una marca para que la app cargue la página aunque ya esté abierta.
    expect(query.get('return')).toBe('/login?redirect=%2Fcrear-liga&vuelta=abc_DEF-');
    const fallback = /S\.browser_fallback_url=([^;]+);/.exec(url)?.[1];
    expect(decodeURIComponent(fallback ?? '')).toBe(
      `${window.location.origin}/login?redirect=%2Fcrear-liga#google-error=unavailable`,
    );
  });
});
