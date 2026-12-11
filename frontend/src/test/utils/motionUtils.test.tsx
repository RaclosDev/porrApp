import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock('react-hot-toast', () => ({ default: toastMock }));

import { celebrate } from '../../utils/celebrate';
import { undoToast } from '../../utils/undoToast';

/** Pinta el aviso que undoToast ha pedido y devuelve su botón «Deshacer». */
function renderShownToast() {
  const content = toastMock.success.mock.calls.at(-1)?.[0] as (shown: {
    id: string;
  }) => ReactElement;
  render(content({ id: 't1' }));
  return screen.getByRole('button', { name: 'Deshacer' });
}

describe('undoToast', () => {
  beforeEach(() => vi.clearAllMocks());

  it('deshace, cierra el aviso y lo confirma', async () => {
    const onUndo = vi.fn().mockResolvedValue(undefined);
    undoToast('Ana eliminada', onUndo, { duration: 5000, undoneMessage: 'Ana vuelve a la mesa' });
    expect(toastMock.success).toHaveBeenCalledWith(expect.any(Function), { duration: 5000 });
    fireEvent.click(renderShownToast());
    expect(toastMock.dismiss).toHaveBeenCalledWith('t1');
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Ana vuelve a la mesa'));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('avisa si no se puede deshacer', async () => {
    undoToast('Recompra apuntada', () => Promise.reject(new Error('sin red')));
    fireEvent.click(renderShownToast());
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
  });
});

describe('celebrate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('lanza papelitos que se borran solos, una vez por hito', () => {
    const origin = document.createElement('div');
    document.body.appendChild(origin);
    expect(celebrate({ key: 'campeon-1', from: origin })).toBe(true);
    expect(document.querySelectorAll('.celebrate-layer span').length).toBeGreaterThan(10);
    vi.advanceTimersByTime(1500);
    expect(document.querySelector('.celebrate-layer')).toBeNull();
    expect(celebrate({ key: 'campeon-1' })).toBe(false);
    expect(celebrate()).toBe(true);
  });

  it('no celebra con movimiento reducido', () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as typeof window.matchMedia;
    expect(celebrate({ key: 'otro' })).toBe(false);
    window.matchMedia = matchMedia;
  });
});
