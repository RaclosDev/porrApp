import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freshVersionUrl } from '../../services/freshVersion';

const controlled = (controller: unknown) =>
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller } });

beforeEach(() => {
  controlled({});
  window.history.replaceState(null, '', '/pagina-nueva?liga=ABC#x');
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
  delete document.documentElement.dataset.fresh;
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

it('con una copia guardada, pide al servidor la app al día para la misma dirección', () => {
  expect(freshVersionUrl()).toBe('/api/abrir/pagina-nueva?liga=ABC#x');
});

it('no insiste si la app ya viene del servidor, si no hay copia guardada o si no hay red', () => {
  controlled(null);
  expect(freshVersionUrl()).toBeNull();
  controlled({});
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  expect(freshVersionUrl()).toBeNull();
  vi.restoreAllMocks();
  document.documentElement.dataset.fresh = '';
  expect(freshVersionUrl()).toBeNull();
});

it('index.html deja la dirección sin el prefijo, con sus parámetros, y no acepta otro dominio', () => {
  const html = readFileSync('index.html', 'utf8');
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
  const open = (path: string) => {
    window.history.replaceState(null, '', path);
    new Function(script)();
    return window.location.pathname + window.location.search + window.location.hash;
  };
  expect(open('/api/abrir/tester-android?liga=ABC&app=android#avisos-token=x')).toBe(
    '/tester-android?liga=ABC&app=android#avisos-token=x',
  );
  expect(open('/api/abrir//otro.sitio/x')).toBe('/api/abrir//otro.sitio/x');
  expect(open('/ranking')).toBe('/ranking');
});
