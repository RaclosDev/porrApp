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
  expect(screen.getByRole('heading', { name: 'Salón de la fama' })).toBeVisible();
  const fijo = within(screen.getByRole('article', { name: 'El Fijo' }));
  // Ana y Luis empatan a 3 torneos: la ficha enseña a uno y cuántos más lo comparten.
  expect(fijo.getByText('Ana')).toBeVisible();
  expect(fijo.getByText('+1')).toBeVisible();
  // Con un solo candidato, el título no sale.
  expect(screen.queryByText('Bolsillo sin fondo')).toBeNull();
});

it('al pulsar una ficha se abre su hoja con la clasificación y se cierra con la X', () => {
  renderHall(sessions);
  const fijo = within(screen.getByRole('article', { name: 'El Fijo' }));
  fireEvent.click(fijo.getByRole('button'));
  const sheet = within(screen.getByRole('dialog', { name: 'El Fijo' }));
  const rows = within(sheet.getByRole('list', { name: 'Clasificación de El Fijo' })).getAllByRole(
    'listitem',
  );
  // Los empatados comparten puesto y los dos van destacados.
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent('1.º');
  expect(rows[1]).toHaveTextContent('1.º');
  expect(rows[1]).toHaveClass('is-top');
  fireEvent.click(sheet.getByRole('button', { name: 'Cerrar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('ninguna ficha va destacada sobre las demás', () => {
  renderHall(sessions);
  screen.getAllByRole('article').forEach((card) => expect(card).not.toHaveClass('is-first'));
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

it('el periodo elegido sigue al recargar, y en otra liga no', () => {
  const hall = (leagueId: string) => (
    <MemoryRouter>
      <PokerHallOfFame leagueId={leagueId} sessions={sessions} />
    </MemoryRouter>
  );
  const first = render(hall('8'));
  fireEvent.click(screen.getByRole('tab', { name: 'Este año' }));
  first.unmount();
  const again = render(hall('8'));
  expect(screen.getByRole('tab', { name: 'Este año' })).toHaveAttribute('aria-selected', 'true');
  again.unmount();
  render(hall('9'));
  expect(screen.getByRole('tab', { name: 'Siempre' })).toHaveAttribute('aria-selected', 'true');
});
