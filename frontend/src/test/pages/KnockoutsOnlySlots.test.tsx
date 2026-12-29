import { appState, useTournamentData, type AppState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { useBracketDraft } from '../../context/AppContext';
import Bracket from '../../pages/Bracket';
import * as api from '../../services/api';
import { defaultBracketState, type BracketState } from '../../store/useAppStore';
import type { GroupOdds } from '../../types/api';
import { firstRoundMatches } from '../../utils/bracketTransitions';
import { standing } from '../fixtures';

vi.mock('../../context/AppContext', () => ({ useBracketDraft: vi.fn() }));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../hooks/useLeaguePredictions', () => ({ useMyLeaguePrediction: () => undefined }));
vi.mock('../../hooks/useScorerPick', () => ({ useCompetitionPlayers: () => ({ players: [] }) }));
vi.mock('../../services/api', () => ({
  createPrediction: vi.fn(),
  fetchMyPredictions: vi.fn(),
  getAuthToken: () => 'jwt',
}));

const letters = 'ABCDEFGHIJKL'.split('');
const groupOdds = Object.fromEntries(
  letters.map((g) => [g, [1, 2, 3, 4].map((n) => ({ name: `${g}${n}` }))]),
) as unknown as GroupOdds;
/** Los dos primeros de cada grupo ya son seguros; quedan los ocho huecos de terceros. */
const groupStandings = Object.fromEntries(
  letters.map((g) => [
    g,
    { [`${g}1`]: standing({ status: 1 }), [`${g}2`]: standing({ status: 2 }) },
  ]),
);

let current: BracketState;
function Page({ start }: { start: BracketState }) {
  const [bracketState, setBracketState] = useState(start);
  useEffect(() => {
    current = bracketState;
  });
  vi.mocked(useBracketDraft).mockReturnValue({
    bracketState,
    setBracketState,
    topScorer: '',
    setTopScorer: vi.fn(),
  } as unknown as ReturnType<typeof useBracketDraft>);
  return <Bracket />;
}
/** Equipos de la primera ronda, en orden. */
const slots = () => firstRoundMatches(current).flatMap((m) => [m.home?.name, m.away?.name]);
const open = async (start: BracketState = defaultBracketState) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page start={start} />
    </QueryClientProvider>,
    { wrapper: MemoryRouter },
  );
  await waitFor(() => expect(slots()).toContain('E1'), { timeout: 5000 });
};
/** Opciones del desplegable de un hueco (móvil y escritorio lo pintan los dos: vale el primero). */
const options = (name: RegExp | string) => {
  const trigger = screen.getAllByRole('button', { name })[0];
  const menu = document.getElementById(trigger.getAttribute('popovertarget') ?? '')!;
  return within(menu).getAllByRole('menuitemradio', { hidden: true });
};
const pick = (slot: RegExp | string, team: string) =>
  act(() => {
    fireEvent.click(options(slot).find((option) => option.textContent?.replace('✓', '') === team)!);
  });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
  appState.mockImplementation(
    () =>
      ({
        leagueKind: 'groupStage',
        userName: 'Ana',
        userId: '7',
        isAuthenticated: true,
        activeGroupId: '10',
        activeGroupPoolFormat: 'KNOCKOUTS_ONLY',
        activeGroupIsLocked: false,
        participantsHashes: [],
        fetchData: vi.fn(),
      }) as unknown as AppState,
  );
  useTournamentData.mockReturnValue({ groupOdds, groupStandings } as never);
});

const EMPTY = /^Seleccionar equipo clasificado/;

it('no ofrece los equipos que ya están en el cuadro', async () => {
  await open();
  const names = options(EMPTY).map((option) => option.textContent);
  expect(names).not.toContain('E1');
  expect(names).toContain('A3');
  pick(EMPTY, 'A3');
  expect(options(EMPTY).map((option) => option.textContent)).not.toContain('A3');
});

it('el equipo elegido se puede cambiar y quitar; el que ya es seguro, no', async () => {
  await open();
  pick(EMPTY, 'A3');
  const index = slots().indexOf('A3');
  pick(/^Cambiar equipo: A3/, 'B3');
  expect(slots()[index]).toBe('B3');
  pick(/^Cambiar equipo: B3/, 'Quitar');
  expect(slots()[index]).toMatch(/^3º /);
  expect(screen.queryByRole('button', { name: /^Cambiar equipo: E1/ })).not.toBeInTheDocument();
});

it('un borrador con un repetido se arregla sin perder el resto', async () => {
  const stuck = structuredClone(defaultBracketState);
  const spare = letters.flatMap((g) => [`${g}3`, `${g}4`]);
  for (const match of firstRoundMatches(stuck))
    for (const side of ['home', 'away'] as const) {
      const [, position, group] = /^(\d)º Grupo (\w)$/.exec(match[side]!.name) ?? [];
      match[side] = { name: position ? `${group}${position}` : spare.shift()! };
    }
  const [first, , third] = firstRoundMatches(stuck);
  third.away = { name: first.home!.name };
  stuck.r16.left[1].away = { name: 'conservado' };
  await open(stuck);
  fireEvent.change(screen.getByLabelText('Nombre de la porra'), { target: { value: 'Mía' } });

  const error = vi.spyOn(toast, 'error');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar porra' }));
  expect(error).toHaveBeenCalledWith('E1 está dos veces en la primera ronda.');
  expect(api.createPrediction).not.toHaveBeenCalled();

  pick(/^Cambiar equipo: E1/, 'L4');
  expect(slots().filter((name) => name === 'E1')).toHaveLength(1);
  expect(current.r16.left[1].away?.name).toBe('conservado');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Guardar porra' }));
  });
  expect(api.createPrediction).toHaveBeenCalledTimes(1);
});
