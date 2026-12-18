import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const handle = { play: vi.fn(), mode: vi.fn(), fit: vi.fn(), dispose: vi.fn() };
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

it('enseña el respaldo mientras carga y lo quita al montar la escena', async () => {
  const { unmount } = render(<Crupier3D fallback={<span>dibujado</span>} />);
  expect(screen.getByText('dibujado')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('dibujado')).toBeNull());
  expect(mountCrupier3D).toHaveBeenCalledWith(
    expect.any(HTMLElement),
    expect.objectContaining({ url: '/poker/crupier.glb' }),
  );
  unmount();
  expect(handle.dispose).toHaveBeenCalled();
});

it('si la escena falla vuelve al respaldo y avisa', async () => {
  mountCrupier3D.mockRejectedValue(new Error('sin WebGL'));
  const onFail = vi.fn();
  render(<Crupier3D fallback={<span>dibujado</span>} onFail={onFail} />);
  await waitFor(() => expect(onFail).toHaveBeenCalled());
  expect(screen.getByText('dibujado')).toBeInTheDocument();
});

it('lanza el gesto del aviso y duerme en los descansos', async () => {
  const { rerender } = render(<Crupier3D auto={false} cue={{ id: 1, action: 'campana' }} />);
  await waitFor(() => expect(handle.play).toHaveBeenCalledWith('Bell'));
  expect(handle.mode).toHaveBeenLastCalledWith('Idle');
  rerender(<Crupier3D auto={false} asleep />);
  expect(handle.mode).toHaveBeenLastCalledWith('Sleep');
});
