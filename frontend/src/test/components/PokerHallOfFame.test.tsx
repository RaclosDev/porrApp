import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PokerHallOfFame from '../../components/poker/PokerHallOfFame';
import type { PokerSession } from '../../services/endpoints/poker';

type Result = PokerSession['results'][number];

const entry = (playerId: number, name: string, place: number, prizeCents = 0, rebuys = 0) =>
  ({ playerId, name, place, paidCents: 1000, prizeCents, rebuys, addOns: 0 }) as Result;
const night = (id: number, date: string, results: Result[]) =>
  ({ id, date, results }) as PokerSession;

const sessions = [
  night(3, '2026-03-01', [entry(1, 'Ana', 1, 3000, 1), entry(2, 'Luis', 2, 1000)]),
  night(2, '2026-02-01', [entry(1, 'Ana', 2, 1000), entry(2, 'Luis', 1, 3000)]),
  night(1, '2025-11-01', [entry(1, 'Ana', 1, 3000), entry(2, 'Luis', 3)]),
];

const renderHall = (history: PokerSession[]) =>
  render(
    <MemoryRouter>
      <PokerHallOfFame sessions={history} />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-01T12:00:00'));
});
afterEach(() => vi.useRealTimers());

it('enseña una ficha por título con quien lo lleva', () => {
  renderHall(sessions);
  expect(screen.getByRole('heading', { name: 'Hall of Fame' })).toBeVisible();
  const fijo = within(screen.getByRole('article', { name: 'El Fijo' }));
  // Ana y Luis empatan a 3 torneos: la ficha lo resume.
  expect(fijo.getByText('Ana y 1 más')).toBeVisible();
  expect(fijo.getByRole('button')).toHaveAttribute('aria-expanded', 'false');
  // Con un solo candidato, el título no sale.
  expect(screen.queryByText('Bolsillo sin fondo')).toBeNull();
});

it('al pulsar una ficha se abre su podio y al pulsarla otra vez se cierra', () => {
  renderHall(sessions);
  const fijo = within(screen.getByRole('article', { name: 'El Fijo' }));
  fireEvent.click(fijo.getByRole('button'));
  expect(fijo.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  expect(fijo.getByRole('list', { name: 'Podio de El Fijo' })).toBeVisible();
  // Solo hay una abierta a la vez.
  const capo = within(screen.getByRole('article', { name: 'El Capo' }));
  fireEvent.click(capo.getByRole('button'));
  expect(fijo.getByRole('button')).toHaveAttribute('aria-expanded', 'false');
  expect(capo.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(capo.getByRole('button'));
  expect(capo.getByRole('button')).toHaveAttribute('aria-expanded', 'false');
});

it('marca la primera tarjeta como destacada', () => {
  renderHall(sessions);
  const [first, second] = screen.getAllByRole('article');
  expect(first).toHaveClass('is-first');
  expect(second).not.toHaveClass('is-first');
});

it('«Este año» deja solo los torneos del año en curso', () => {
  renderHall(sessions);
  expect(screen.getAllByText('3 torneos', { exact: false })[0]).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Este año' }));
  expect(screen.queryByText('3 torneos', { exact: false })).toBeNull();
  expect(screen.getAllByText('2 torneos', { exact: false }).length).toBeGreaterThan(0);
});

it('sin torneos suficientes explica por qué no hay títulos', () => {
  renderHall([]);
  expect(screen.getByText('Aún no hay títulos')).toBeVisible();
});
