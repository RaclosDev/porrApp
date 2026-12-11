import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DialogBackdrop from '../../components/DialogBackdrop';
import { useDragReorder } from '../../hooks/useDragReorder';
import { usePageFade } from '../../hooks/usePageFade';

/** Web Animations no existe en jsdom: se simula para recorrer el camino de los navegadores. */
function stubAnimate() {
  const animate = vi.fn(
    (_keyframes: Keyframe[], _options?: KeyframeAnimationOptions) =>
      ({ cancel: vi.fn(), onfinish: null }) as unknown as Animation,
  );
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: animate });
  return animate;
}

afterEach(() => {
  delete (Element.prototype as Partial<Element>).animate;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('usePageFade', () => {
  it('anima el contenido al cambiar de ruta, no al entrar', () => {
    const animate = stubAnimate();
    const main = document.createElement('main');
    const { result, rerender } = renderHook(({ route }) => usePageFade<HTMLElement>(route), {
      initialProps: { route: '/' },
    });
    (result.current as { current: HTMLElement | null }).current = main;
    rerender({ route: '/' });
    expect(animate).not.toHaveBeenCalled();
    rerender({ route: '/ranking' });
    expect(animate).toHaveBeenCalledTimes(1);
  });
});

describe('DialogBackdrop', () => {
  it('al cerrarse deja una copia inerte que se desvanece y se borra', () => {
    vi.useFakeTimers();
    const animate = stubAnimate();
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const onDismiss = vi.fn();
    const { getByRole, unmount } = render(
      <DialogBackdrop id="dlg" className="paper-dialog-overlay" onDismiss={onDismiss}>
        <div role="dialog" id="inner">
          Hola
        </div>
      </DialogBackdrop>,
    );
    fireEvent.click(getByRole('presentation'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    now.mockReturnValue(500);
    unmount();
    const ghost = document.body.querySelector<HTMLElement>('.paper-dialog-overlay');
    expect(ghost).not.toBeNull();
    expect(ghost?.getAttribute('aria-hidden')).toBe('true');
    expect(ghost?.hasAttribute('inert')).toBe(true);
    expect(document.getElementById('inner')).toBeNull();
    expect(animate).toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(document.body.querySelector('.paper-dialog-overlay')).toBeNull();
  });

  it('no deja copia si se cierra nada más abrirse', () => {
    stubAnimate();
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const { unmount } = render(
      <DialogBackdrop className="paper-dialog-overlay" onDismiss={() => {}}>
        <div />
      </DialogBackdrop>,
    );
    unmount();
    expect(document.body.querySelector('.paper-dialog-overlay')).toBeNull();
  });
});

function List({ onMove }: { onMove: (from: number, to: number) => void }) {
  const drag = useDragReorder(onMove);
  return (
    <ul>
      {['a', 'b', 'c'].map((key, index) => (
        <li key={key} data-flip-key={key}>
          <span data-testid={`handle-${key}`} {...drag(index)} />
        </li>
      ))}
    </ul>
  );
}

describe('useDragReorder', () => {
  it('mueve la fila al cruzar la mitad de otra y la suelta al levantar el dedo', () => {
    // Cada fila mide 40 px, una debajo de otra.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const index = Array.from(this.parentElement?.children ?? []).indexOf(this);
      return { top: index * 40, height: 40 } as DOMRect;
    });
    const onMove = vi.fn();
    const { getByTestId } = render(<List onMove={onMove} />);
    const handle = getByTestId('handle-a');
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 });
    expect(handle.closest('li')?.classList.contains('is-dragging')).toBe(true);
    fireEvent.pointerMove(handle, { clientY: 50 });
    expect(onMove).toHaveBeenLastCalledWith(0, 1);
    fireEvent.pointerMove(handle, { clientY: 200 });
    expect(onMove).toHaveBeenLastCalledWith(1, 2);
    fireEvent.pointerUp(handle);
    expect(handle.closest('li')?.classList.contains('is-dragging')).toBe(false);
    fireEvent.pointerMove(handle, { clientY: 0 });
    expect(onMove).toHaveBeenCalledTimes(2);
  });

  it('ignora el botón secundario', () => {
    const onMove = vi.fn();
    const { getByTestId } = render(<List onMove={onMove} />);
    fireEvent.pointerDown(getByTestId('handle-b'), { button: 2 });
    expect(getByTestId('handle-b').closest('li')?.classList.contains('is-dragging')).toBe(false);
  });
});

describe('useSettled', () => {
  it('pasa a asentado cuando acaba la carga', async () => {
    vi.useFakeTimers();
    const { useSettled, useSettledRef } = await import('../../hooks/useSettled');
    const { result } = renderHook(() => ({ state: useSettled(500), ref: useSettledRef(500) }));
    expect(result.current.state).toBe(false);
    expect(result.current.ref.current).toBe(false);
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current.state).toBe(true);
    expect(result.current.ref.current).toBe(true);
  });
});
