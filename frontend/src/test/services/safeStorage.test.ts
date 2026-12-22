import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const real = Object.getOwnPropertyDescriptor(window, 'localStorage')!;

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});
afterEach(() => {
  Object.defineProperty(window, 'localStorage', real);
  vi.restoreAllMocks();
});

const block = () =>
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get: () => {
      throw new DOMException('bloqueado', 'SecurityError');
    },
  });

it('con el almacenamiento bloqueado guarda en memoria', async () => {
  block();
  const { safeLocal } = await import('../../services/safeStorage');

  safeLocal.setItem('a', '1');

  expect(safeLocal.getItem('a')).toBe('1');
  expect(safeLocal.keys()).toEqual(['a']);
  safeLocal.removeItem('a');
  expect(safeLocal.getItem('a')).toBeNull();
});

it('lleno, lo nuevo manda sobre lo que se quedó guardado', async () => {
  localStorage.setItem('a', 'viejo');
  const { safeLocal } = await import('../../services/safeStorage');
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('lleno', 'QuotaExceededError');
  });

  safeLocal.setItem('a', 'nuevo');
  expect(safeLocal.getItem('a')).toBe('nuevo');

  setItem.mockRestore();
  safeLocal.setItem('a', 'otro');
  expect(localStorage.getItem('a')).toBe('otro');
});

it('con el almacenamiento bloqueado la app arranca y se puede entrar', async () => {
  block();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ token: 'jwt', participantName: 'Ana' }), { status: 200 }),
    ),
  );
  const { loginWithPassword, getAuthToken } = await import('../../services/http');
  const { useAppStore } = await import('../../store/useAppStore');

  await loginWithPassword('ana@example.com', 'clave-de-prueba');
  useAppStore.getState().setUserName('Ana');

  expect(getAuthToken()).toBe('jwt');
  expect(useAppStore.getState().userName).toBe('Ana');
  vi.unstubAllGlobals();
});
