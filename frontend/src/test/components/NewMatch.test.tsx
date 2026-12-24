import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import NewMatch from '../../components/board/NewMatch';
import { createMatch } from '../../services/endpoints/board';
import { league } from '../boardFixtures';

vi.mock(import('../../services/endpoints/board'), async (original) => ({
  ...(await original()),
  createMatch: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(createMatch).mockReset().mockRejectedValue(new Error('sin respuesta'));
});

it('repetir «empezar» tras perder la respuesta lleva la misma clave; otra partida, otra', async () => {
  const board = {
    busy: false,
    changeMatch: (action: () => Promise<unknown>) => action().catch(() => undefined),
  };
  render(
    <MemoryRouter>
      <NewMatch board={board as never} league={league()} />
    </MemoryRouter>,
  );
  const players = league().players;
  const pick = async (name: string) =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name: new RegExp(name) })));
  const start = async () =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name: /Empezar/ })));
  const keys = () => vi.mocked(createMatch).mock.calls.map(([, draft]) => draft.clientRequestId);

  await start();
  await start();
  expect(keys()).toHaveLength(2);
  expect(keys()[0]).toBeTruthy();
  expect(keys()[1]).toBe(keys()[0]);

  await pick(players[players.length - 1].name);
  await start();
  expect(keys()).toHaveLength(3);
  expect(keys()[2]).not.toBe(keys()[0]);
});

it('al cambiar de juego no se mandan los datos extra del anterior', async () => {
  const field = (key: string, label: string) => ({
    key,
    label,
    scope: 'MATCH' as const,
    type: 'TEXT' as const,
    options: null,
  });
  const base = league();
  const games = base.games.map((game, index) => ({
    ...game,
    sheet: 'FINAL' as const,
    rules: { fields: [index === 0 ? field('mapa', 'Mapa') : field('mazo', 'Mazo')] },
  }));
  const board = {
    busy: false,
    changeMatch: (action: () => Promise<unknown>) => action().catch(() => undefined),
  };
  render(
    <MemoryRouter>
      <NewMatch board={board as never} league={{ ...base, games }} />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText('Mapa'), { target: { value: 'Europa' } });
  fireEvent.click(screen.getByRole('radio', { name: games[1].name }));
  fireEvent.change(screen.getByLabelText('Mazo'), { target: { value: 'Rojo' } });
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Empezar/ })));
  expect(vi.mocked(createMatch).mock.calls[0][1].fields).toEqual({ mazo: 'Rojo' });
  fireEvent.click(screen.getByRole('radio', { name: games[0].name }));
  expect(screen.getByLabelText('Mapa')).toHaveValue('Europa');
});

it('en la primera partida de la quedada salen marcados quienes dijeron que vienen', () => {
  const base = league();
  const [a, b, c] = base.players.map((player) => player.id);
  const night = (attendance: object[]) =>
    ({ ...base, myPlayerId: a, tonight: { ...base.tonight, matches: [], attendance } }) as never;
  const marked = () =>
    base.players
      .filter(
        ({ name }) => screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true',
      )
      .map(({ id }) => id);
  const show = (attendance: object[]) =>
    render(
      <MemoryRouter>
        <NewMatch board={{ busy: false } as never} league={night(attendance)} />
      </MemoryRouter>,
    );

  const first = show([
    { playerId: b, answer: 'YES' },
    { playerId: c, answer: 'MAYBE' },
  ]);
  expect(marked()).toEqual([a, b]);
  expect(screen.getByText('Los que vienen')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Vaciar' }));
  expect(marked()).toEqual([]);
  first.unmount();

  const second = show([
    { playerId: a, answer: 'NO' },
    { playerId: b, answer: 'YES' },
    { playerId: c, answer: 'YES' },
  ]);
  expect(marked()).toEqual([b, c]);
  second.unmount();

  show([{ playerId: b, answer: 'NO' }]);
  expect(marked()).toEqual([a]);
});
