import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useScrollToPending } from '../../hooks/useScrollToPending';
import { TO_PENDING } from '../../utils/toPending';

const scrollTo = vi.fn();

/** Una tarjeta de partido a esa altura de la página, con el título de su día justo encima. */
const card = (id: number, top: number) => (
  <section key={id}>
    <h2 className="match-day" data-top={top - 40}>
      Hoy
    </h2>
    <div id={`partido-${id}`} data-top={top} />
  </section>
);

type Tops = Record<number, number>;

function Matchdays({ pending, tops, ready }: { pending: number; tops: Tops; ready: boolean }) {
  useScrollToPending(pending, ready);
  return <>{Object.entries(tops).map(([id, top]) => card(Number(id), top))}</>;
}

/** Entra en Jornadas desde otra pantalla con ese estado en el enlace. */
const arriving = (state: unknown, pending: number, tops: Tops, ready = true) => (
  <MemoryRouter>
    <Routes>
      <Route path="/" element={<Navigate to="/jornadas" state={state} />} />
      <Route path="/jornadas" element={<Matchdays pending={pending} tops={tops} ready={ready} />} />
    </Routes>
  </MemoryRouter>
);

beforeEach(() => {
  vi.stubGlobal('scrollTo', scrollTo.mockClear());
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('scrollY', 0);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const top = Number((this as HTMLElement).dataset.top ?? 0);
    return { top, bottom: top + 160 } as DOMRect;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('baja al primero que falta, con el título de su día, y solo una vez', () => {
  const tops = { 9: 1500, 10: 1700 };
  const { rerender } = render(arriving(TO_PENDING, 9, tops));
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 1384, left: 0, behavior: 'instant' });
  // Predicho ese, el siguiente no arrastra la página.
  rerender(arriving(TO_PENDING, 10, tops));
  expect(scrollTo).toHaveBeenCalledOnce();
});

it('no mueve la página si el partido ya se ve', () => {
  render(arriving(TO_PENDING, 9, { 9: 300 }));
  expect(scrollTo).not.toHaveBeenCalled();
});

it('no la mueve quien entra a mirar, ni si la persona ya ha bajado', () => {
  render(arriving(undefined, 9, { 9: 1500 })).unmount();
  vi.stubGlobal('scrollY', 120);
  render(arriving(TO_PENDING, 9, { 9: 1500 }));
  expect(scrollTo).not.toHaveBeenCalled();
});

const TAPPED = { round: 'Jornada 15', match: 12 };

it('el partido tocado en la portada manda sobre el que falta, aunque el servidor aún no conteste', () => {
  render(arriving(TAPPED, 9, { 9: 900, 12: 1500 }, false));
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 1384, left: 0, behavior: 'instant' });
});

it('si el partido tocado ya no está en la lista, no salta a otro', () => {
  render(arriving(TAPPED, 9, { 9: 1500 }));
  expect(scrollTo).not.toHaveBeenCalled();
});

it('si la persona toca la página antes de que llegue el partido, no se la mueve', () => {
  const { rerender } = render(arriving(TAPPED, 9, {}, false));
  fireEvent.pointerDown(document.body);
  rerender(arriving(TAPPED, 9, { 12: 1500 }));
  expect(scrollTo).not.toHaveBeenCalled();
});
