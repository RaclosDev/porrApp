import { act, render, waitFor } from '@testing-library/react';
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
vi.mock('../../../components/poker/crupier/crupier3dScene', () => ({ mountCrupier3D }));

import { Crupier3D, canRender3d } from '../../../components/poker/crupier/Crupier3D';
import { CRUPIER_ACTION } from '../../../components/poker/PokerTv';

beforeEach(() => {
  mountCrupier3D.mockReset().mockResolvedValue(handle);
  Object.values(handle).forEach((spy) => spy.mockClear());
});
afterEach(() => vi.useRealTimers());

it('sin WebGL2 no se activa', () => {
  expect(canRender3d()).toBe(false);
});

// Va el primero: después ya queda una escena guardada y no se vuelve a cargar.
it('si la escena falla no pinta nada ni dice que esté lista', async () => {
  mountCrupier3D.mockRejectedValue(new Error('sin WebGL'));
  const onLive = vi.fn();
  const { container } = render(<Crupier3D onLive={onLive} />);
  await waitFor(() => expect(container).toBeEmptyDOMElement());
  expect(onLive).not.toHaveBeenCalled();
});

it('monta la escena con el modelo de la liga', async () => {
  render(<Crupier3D />);
  await waitFor(() =>
    expect(mountCrupier3D).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ url: '/poker/crupier.glb', data: expect.any(Function) }),
    ),
  );
});

it('al salir guarda la escena y al volver la reutiliza sin cargarla otra vez', async () => {
  const first = render(<Crupier3D />);
  await waitFor(() => expect(handle.mode).toHaveBeenCalled());
  const loads = mountCrupier3D.mock.calls.length;
  first.unmount();
  expect(handle.detach).toHaveBeenCalled();
  expect(handle.dispose).not.toHaveBeenCalled();
  render(<Crupier3D />);
  expect(handle.attach).toHaveBeenCalledWith(expect.any(HTMLElement));
  expect(mountCrupier3D).toHaveBeenCalledTimes(loads);
});

it('lanza el gesto del aviso y duerme en los descansos', async () => {
  const { rerender } = render(<Crupier3D cue={{ id: 1, action: 'campana' }} />);
  await waitFor(() => expect(handle.play).toHaveBeenCalledWith('Bell'));
  expect(handle.mode).toHaveBeenLastCalledWith('Idle', true);
  rerender(<Crupier3D asleep />);
  expect(handle.mode).toHaveBeenLastCalledWith('Sleep', false);
});

it('deja de pintar cuando sale de la pantalla y sigue al volver', async () => {
  let notify: (entries: { isIntersecting: boolean }[]) => void = () => undefined;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof notify) {
        notify = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  render(<Crupier3D />);
  await waitFor(() => expect(handle.mode).toHaveBeenCalled());
  act(() => notify([{ isIntersecting: false }]));
  expect(handle.pause).toHaveBeenLastCalledWith(true);
  act(() => notify([{ isIntersecting: true }]));
  expect(handle.pause).toHaveBeenLastCalledWith(false);
  vi.unstubAllGlobals();
});

it('no se pinta mientras otra vista la tapa', async () => {
  const { rerender } = render(<Crupier3D paused />);
  await waitFor(() => expect(handle.pause).toHaveBeenLastCalledWith(true));
  rerender(<Crupier3D />);
  expect(handle.pause).toHaveBeenLastCalledWith(false);
});

it.each([
  ['level', 'Bell'],
  ['break', 'Coffee'],
  ['warning', 'Watch'],
  ['rebuy', 'Gun'],
  ['addOn', 'Till'],
  ['out', 'Out'],
] as const)('con el aviso «%s» hace su gesto', async (kind, clip) => {
  render(<Crupier3D cue={{ id: kind, action: CRUPIER_ACTION[kind] }} />);
  await waitFor(() => expect(handle.play).toHaveBeenCalledWith(clip));
});
