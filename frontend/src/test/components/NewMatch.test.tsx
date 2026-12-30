import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import NewMatch from '../../components/board/NewMatch';
import { createMatch } from '../../services/endpoints/board';
import { league } from '../boardFixtures';
import { closePeople, moveTo, openPeople, pickPlayers, seated, teamOf } from '../boardTable';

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
  const start = async () =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name: /Empezar/ })));
  const keys = () => vi.mocked(createMatch).mock.calls.map(([, draft]) => draft.clientRequestId);

  await start();
  await start();
  expect(keys()).toHaveLength(2);
  expect(keys()[0]).toBeTruthy();
  expect(keys()[1]).toBe(keys()[0]);

  await pickPlayers(players[players.length - 1].name);
  await start();
  expect(keys()).toHaveLength(3);
  expect(keys()[2]).not.toBe(keys()[0]);
});

it('en la primera partida de la quedada salen sentados quienes dijeron que vienen', async () => {
  const base = league();
  const [a, b, c] = base.players.map((player) => player.id);
  const night = (attendance: object[]) =>
    ({ ...base, myPlayerId: a, tonight: { ...base.tonight, matches: [], attendance } }) as never;
  const marked = () =>
    base.players.filter(({ name }) => seated().includes(name)).map(({ id }) => id);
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
  expect(openPeople().getByText('Los que vienen')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Vaciar' }));
  await closePeople();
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

const NAMES = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco'];

/** Mus (por equipos) y Bandos, con la última partida de hoy que se dé. */
function showTeams(lastSides?: { name: string | null; playerIds: number[] }[]) {
  const base = league();
  const players = NAMES.map((name, index) => ({ ...base.players[0], id: 101 + index, name }));
  const game = (id: number, name: string, teams: 'TEAMS' | 'FACTIONS') => ({
    ...base.games[0],
    id,
    name,
    sheet: 'FINAL' as const,
    rules: { teams },
  });
  const matches = lastSides ? [{ gameId: 1, sheet: 'FINAL', sides: lastSides }] : [];
  const board = {
    busy: false,
    changeMatch: (action: () => Promise<unknown>) => action().catch(() => undefined),
  };
  render(
    <MemoryRouter>
      <NewMatch
        board={board as never}
        league={
          {
            ...base,
            players,
            games: [game(1, 'Mus', 'TEAMS'), game(2, 'Bandos', 'FACTIONS')],
            myPlayerId: 101,
            tonight: { ...base.tonight, attendance: [], matches },
          } as never
        }
      />
    </MemoryRouter>,
  );
}

it('al quitar un equipo o añadir a alguien, todos quedan en un equipo que existe y sin descompensar', async () => {
  showTeams();
  const fewer = () => fireEvent.click(screen.getByRole('button', { name: 'Un equipo menos' }));
  const more = () => fireEvent.click(screen.getByRole('button', { name: 'Un equipo más' }));
  const teams = () => NAMES.slice(0, 3).map(teamOf);

  await pickPlayers('Dos', 'Tres');
  more();
  moveTo('Tres', '3');
  fewer();
  expect(teams()).toEqual(['1', '2', '1']);
  moveTo('Tres', '2');
  expect(teams()).toEqual(['1', '2', '2']);
  await pickPlayers('Cuatro');
  expect(teamOf('Cuatro')).toBe('1');
});

it('en otro juego por equipos siguen las parejas; en uno de bandos, no', async () => {
  showTeams([
    { name: 'Los de casa', playerIds: [101, 102] },
    { name: 'Equipo 2', playerIds: [103, 104] },
  ]);
  const teams = () => NAMES.slice(0, 4).map(teamOf);
  expect(teams()).toEqual(['1', '1', '2', '2']);
  expect(screen.getByLabelText('Nombre del equipo 1')).toHaveValue('Los de casa');
  expect(screen.getByLabelText('Nombre del equipo 2')).toHaveValue('');

  // Cambiar a Dos por Cinco: entra en su sitio y los demás no se mueven.
  await pickPlayers('Dos', 'Cinco');
  expect(['Uno', 'Tres', 'Cuatro', 'Cinco'].map(teamOf)).toEqual(['1', '2', '2', '1']);

  fireEvent.click(screen.getByRole('radio', { name: 'Bandos' }));
  expect(['Uno', 'Tres', 'Cuatro', 'Cinco'].map(teamOf)).toEqual(['1', '2', '1', '2']);
});

it('«Vaciar» olvida también las parejas', async () => {
  showTeams([
    { name: 'Los de casa', playerIds: [101, 102] },
    { name: null, playerIds: [103, 104] },
  ]);
  openPeople();
  fireEvent.click(screen.getByRole('button', { name: 'Vaciar' }));
  await closePeople();
  await pickPlayers('Uno', 'Dos');
  expect(['Uno', 'Dos'].map(teamOf)).toEqual(['1', '2']);
  expect(screen.getByLabelText('Nombre del equipo 1')).toHaveValue('');
});
