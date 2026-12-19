import { render, waitFor } from '@testing-library/react';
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

import { Crupier3D, crupier3dEnabled } from '../../../components/poker/crupier/Crupier3D';

beforeEach(() => {
  mountCrupier3D.mockReset().mockResolvedValue(handle);
  Object.values(handle).forEach((spy) => spy.mockClear());
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

it('sin WebGL2 no se activa: se queda el crupier dibujado', () => {
  expect(crupier3dEnabled()).toBe(false);
});

// Va el primero: después ya queda una escena guardada y no se vuelve a cargar.
it('si la escena falla avisa y no pinta nada', async () => {
  mountCrupier3D.mockRejectedValue(new Error('sin WebGL'));
  const onFail = vi.fn();
  const { container } = render(<Crupier3D onFail={onFail} />);
  await waitFor(() => expect(onFail).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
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
  expect(handle.mode).toHaveBeenLastCalledWith('Idle');
  rerender(<Crupier3D asleep />);
  expect(handle.mode).toHaveBeenLastCalledWith('Sleep');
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
  notify([{ isIntersecting: false }]);
  expect(handle.pause).toHaveBeenLastCalledWith(true);
  notify([{ isIntersecting: true }]);
  expect(handle.pause).toHaveBeenLastCalledWith(false);
  vi.unstubAllGlobals();
});
