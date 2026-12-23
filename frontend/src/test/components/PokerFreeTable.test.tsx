import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const handle = {
  play: vi.fn(),
  mode: vi.fn(),
  fit: vi.fn(),
  attach: vi.fn(),
  detach: vi.fn(),
  pause: vi.fn(),
  dispose: vi.fn(),
};
const mountCrupier3D = vi.fn();
vi.mock('../../components/poker/crupier/crupier3dScene', () => ({ mountCrupier3D }));

const RENDERER = 1;
class NoResize {
  observe() {}
  disconnect() {}
}
/** El navegador de la prueba, con la tarjeta gráfica que se diga (o sin WebGL2). */
function withGpu(renderer: string | null) {
  vi.stubGlobal('WebGL2RenderingContext', class {});
  vi.stubGlobal('ResizeObserver', NoResize);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    renderer === null
      ? null
      : ({
          RENDERER,
          getExtension: () => null,
          getParameter: () => renderer,
        } as unknown as RenderingContext),
  );
}

/** Módulo nuevo en cada prueba: si puede con el 3D se mira una sola vez por sesión. */
async function renderTable(props: { asleep?: boolean; holding?: boolean } = {}) {
  vi.resetModules();
  const { default: PokerFreeTable } = await import('../../components/poker/PokerFreeTable');
  render(<PokerFreeTable {...props}>Preparar torneo</PokerFreeTable>);
}
const still = () => document.querySelector('.crupier-still img')?.getAttribute('src');
const scene = () => document.querySelector('.crupier-3d-stage');

beforeEach(() => {
  mountCrupier3D.mockReset().mockResolvedValue(handle);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['sin WebGL2', null],
  ['sin tarjeta gráfica', 'Google SwiftShader'],
])('%s sale la imagen fija y no se pide la escena', async (_, renderer) => {
  withGpu(renderer);
  await renderTable();
  expect(still()).toContain('crupier-normal');
  expect(scene()).toBeNull();
  expect(mountCrupier3D).not.toHaveBeenCalled();
});

it('cada postura tiene su imagen', async () => {
  withGpu(null);
  await renderTable({ asleep: true });
  expect(still()).toContain('crupier-dormido');
  cleanup();
  await renderTable({ holding: true });
  expect(still()).toContain('crupier-cartel');
});

it('si falla el modelo se queda la imagen fija', async () => {
  withGpu('NVIDIA GeForce');
  mountCrupier3D.mockRejectedValue(new Error('crupier.glb: 404'));
  await renderTable();
  expect(scene()).not.toBeNull();
  await waitFor(() => expect(scene()).toBeNull());
  expect(still()).toContain('crupier-normal');
});

it('la imagen fija se ve mientras carga la escena y se quita cuando ya está pintada', async () => {
  withGpu('NVIDIA GeForce');
  await renderTable();
  expect(still()).toContain('crupier-normal');
  await waitFor(() => expect(still()).toBeUndefined());
  expect(scene()).not.toBeNull();
});

it('con «reducir movimiento» se queda la imagen fija', async () => {
  withGpu('NVIDIA GeForce');
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
  await renderTable();
  expect(still()).toContain('crupier-normal');
  expect(scene()).toBeNull();
});
