import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MatchWall from '../../components/landing/MatchWall';

const crestImages = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('.match-card__crest')].filter(
    (el) => el.style.backgroundImage,
  );

/** jsdom no maquetea: la fila mide 4 tarjetas de 200 px por pantalla de 400 px, desplazada `shift` px. */
function layout(shift: number) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const rect = (left: number, width: number, top = 0, height = 100) =>
      ({ left, right: left + width, width, top, bottom: top + height, height }) as DOMRect;
    if (this.classList.contains('match-wall__row')) return rect(shift, 100000);
    if (this.classList.contains('match-card')) {
      const index = [...(this.parentElement?.children ?? [])].indexOf(this);
      return rect(shift + index * 220, 200);
    }
    return rect(0, 0);
  });
}

describe('MatchWall', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 400);
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('sin red'))),
    );
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('solo pide los escudos de las tarjetas que están en pantalla o a punto de entrar', async () => {
    layout(0);
    const { container } = render(<MatchWall />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    const requested = crestImages(container).length;
    const total = container.querySelectorAll('.match-card__crest').length;
    expect(total).toBeGreaterThan(100);
    expect(requested).toBeGreaterThan(0);
    expect(requested).toBeLessThan(total / 4);
  });

  it('pide los de las tarjetas nuevas al avanzar la fila y no retira los ya pedidos', async () => {
    layout(0);
    const { container } = render(<MatchWall />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    const before = crestImages(container).length;
    layout(-1000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(crestImages(container).length).toBeGreaterThan(before);
  });

  it('no pide nada en una fila oculta', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      right: 0,
      width: 0,
      top: 0,
      bottom: 0,
      height: 0,
    } as DOMRect);
    const { container } = render(<MatchWall />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(crestImages(container)).toHaveLength(0);
  });
});
