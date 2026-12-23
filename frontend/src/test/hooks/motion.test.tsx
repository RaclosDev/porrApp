import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AnimatedNumber from '../../components/AnimatedNumber';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import { useFlip } from '../../hooks/useFlip';
import { useSlideDirection } from '../../hooks/useSlideDirection';

describe('useSlideDirection', () => {
  it('entra por la derecha al avanzar y por la izquierda al retroceder', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ position }) => useSlideDirection(position), {
      initialProps: { position: 3 },
    });
    expect(result.current).toBe('');
    // La jornada que llega con los datos al entrar no se desliza.
    rerender({ position: 13 });
    expect(result.current).toBe('');
    act(() => vi.advanceTimersByTime(800));
    rerender({ position: 14 });
    expect(result.current).toBe('slide-from-right');
    rerender({ position: 14 });
    expect(result.current).toBe('slide-from-right');
    rerender({ position: 1 });
    expect(result.current).toBe('slide-from-left');
    vi.useRealTimers();
  });
});

describe('useCopiedFlag', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('marca el botón copiado y lo suelta pasado el tiempo', () => {
    const { result } = renderHook(() => useCopiedFlag<'code' | 'link'>(1000));
    expect(result.current[0]).toBeNull();
    act(() => result.current[1]('code'));
    expect(result.current[0]).toBe('code');
    act(() => result.current[1]('link'));
    expect(result.current[0]).toBe('link');
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current[0]).toBeNull();
  });
});

/** Web Animations no existe en jsdom: se simula para recorrer el camino de los navegadores. */
function stubAnimate() {
  const animate = vi.fn(
    (_keyframes: Keyframe[], _options?: KeyframeAnimationOptions) =>
      ({ cancel: vi.fn() }) as unknown as Animation,
  );
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: animate });
  Object.defineProperty(Element.prototype, 'getAnimations', {
    configurable: true,
    value: () => [],
  });
  return animate;
}

function unstubAnimate() {
  delete (Element.prototype as Partial<Element>).animate;
  delete (Element.prototype as Partial<Element>).getAnimations;
}

function Rows({ order }: { order: string[] }) {
  const ref = useFlip<HTMLUListElement>(order.join());
  return (
    <ul ref={ref}>
      {order.map((key) => (
        <li key={key} data-flip-key={key}>
          {key}
        </li>
      ))}
    </ul>
  );
}

describe('useFlip', () => {
  afterEach(unstubAnimate);

  it('desliza las filas que cambian de sitio desde donde estaban', () => {
    const animate = stubAnimate();
    // jsdom no maqueta: cada fila «mide» 40 px según su posición en la lista.
    const offsetTop = vi
      .spyOn(HTMLElement.prototype, 'offsetTop', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return Array.from(this.parentElement?.children ?? []).indexOf(this) * 40;
      });
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const { rerender } = render(<Rows order={['a', 'b', 'c']} />);
    // Lo que se recoloca mientras cargan los datos no se anima.
    rerender(<Rows order={['b', 'a', 'c']} />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<Rows order={['a', 'b', 'c']} />);
    now.mockReturnValue(2000);
    rerender(<Rows order={['c', 'a', 'b', 'd']} />);
    // c sube 80 px; a y b bajan 40; d es nueva y no se anima.
    expect(animate).toHaveBeenCalledTimes(3);
    expect(animate.mock.calls[0]?.[0]).toEqual([
      { transform: 'translateY(80px)' },
      { transform: 'translateY(0)' },
    ]);
    offsetTop.mockRestore();
    now.mockRestore();
  });

  it('las filas que salen y llegan fuera de la pantalla se colocan sin animarse', () => {
    const animate = stubAnimate();
    const index = (el: HTMLElement) => Array.from(el.parentElement?.children ?? []).indexOf(el);
    const offsetTop = vi
      .spyOn(HTMLElement.prototype, 'offsetTop', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return index(this) * 2000;
      });
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return { top: index(this) * 2000, height: 40 } as DOMRect;
      });
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const { rerender } = render(<Rows order={['a', 'b', 'c', 'd']} />);
    now.mockReturnValue(2000);
    rerender(<Rows order={['b', 'a', 'd', 'c']} />);
    // a y b cruzan la pantalla; c y d están muy por debajo.
    expect(animate).toHaveBeenCalledTimes(2);
    offsetTop.mockRestore();
    rect.mockRestore();
    now.mockRestore();
  });

  it('no anima sin Web Animations', () => {
    const { rerender } = render(<Rows order={['a', 'b']} />);
    rerender(<Rows order={['b', 'a']} />);
    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['b', 'a']);
  });
});

describe('AnimatedNumber', () => {
  afterEach(unstubAnimate);

  it('enseña el valor tal cual la primera vez y sin animación', () => {
    const { rerender } = render(<AnimatedNumber value={12} />);
    expect(screen.getByText('12')).toBeInTheDocument();
    rerender(<AnimatedNumber value={30} format={(n) => `${Math.round(n)} pts`} />);
    expect(screen.getByText('30 pts')).toBeInTheDocument();
  });

  it('cuenta del valor anterior al nuevo y deja solo el final a los lectores', () => {
    stubAnimate();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const { container, rerender } = render(<AnimatedNumber value={10} />);
    // El ajuste de la carga (todos «sin predecir» y luego 0) se enseña directamente.
    rerender(<AnimatedNumber value={0} />);
    expect(container.textContent).toBe('0');
    now.mockReturnValue(2000);
    rerender(<AnimatedNumber value={100} duration={100} />);
    now.mockReturnValue(2000);
    act(() => frames.shift()?.(2050));
    const hidden = container.querySelector('[aria-hidden="true"]');
    expect(Number(hidden?.textContent)).toBeGreaterThan(0);
    expect(Number(hidden?.textContent)).toBeLessThan(100);
    expect(container.querySelector('.sr-only')?.textContent).toBe('100');
    act(() => frames.shift()?.(2100));
    expect(container.textContent).toBe('100');
    vi.restoreAllMocks();
  });
});
