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
import { markBracketEdited } from '../../utils/bracketEdits';
import { firstRoundMatches } from '../../utils/bracketTransitions';
import { standing } from '../fixtures';

vi.mock('../../context/AppContext', () => ({ useBracketDraft: vi.fn() }));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../hooks/useLeaguePredictions', () => ({ useMyLeaguePrediction: () => undefined }));
vi.mock('../../hooks/useScorerPick', () => ({ useCompetitionPlayers: () => ({ players: [] }) }));
vi.mock('../../services/api', () => ({
  createPrediction: vi.fn(),
  fetchCustomLockState: vi.fn(),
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
  vi.mocked(api.fetchCustomLockState).mockResolvedValue({
    lockedGroups: [],
    lockedPicks: [],
    anyLocked: false,
    nextLockAt: '2026-06-10T20:00:00',
  } as never);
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

it('dice cuándo se cierra donde se rellena', async () => {
  await open();
  expect(await screen.findByText('Cierra mié 10 jun, 20:00')).toBeInTheDocument();
});

it('la hora del cierre sale con la pantalla, sin esperar al estado del cierre', async () => {
  vi.mocked(api.fetchCustomLockState).mockReturnValue(new Promise(() => {}));
  const league = appState();
  appState.mockImplementation(() => ({ ...league, activeGroupLockDate: '2026-06-10T20:00:00' }));
  await open();
  expect(screen.getByText('Cierra mié 10 jun, 20:00')).toBeInTheDocument();
});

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

/** Los cruces oficiales de 16avos con tercero que ya se saben: E1-A3 e I1-C3. */
const drawnThirds = () => {
  const league = appState();
  const game = (home: string, away: string) => ({
    home,
    away,
    round: 'r32',
    date: '2026-06-29T21:00:00',
  });
  appState.mockImplementation(
    () => ({ ...league, allGames: [game('E1', 'A3'), game('I1', 'C3')] }) as unknown as AppState,
  );
};
const slotOf = (rival: string) => slots()[slots().indexOf(rival) + 1];

it('los terceros con cruce conocido se colocan solos; los demás se siguen eligiendo', async () => {
  drawnThirds();
  await open();
  await waitFor(() => expect(slotOf('E1')).toBe('A3'));
  expect(slotOf('I1')).toBe('C3');
  expect(slotOf('D1')).toMatch(/^3º /);
  expect(screen.queryByRole('button', { name: /^Cambiar equipo: A3/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/ese cruce/)).not.toBeInTheDocument();
});

it('un tercero elegido que no juega ese cruce se conserva, se dice y se corrige', async () => {
  drawnThirds();
  const chosen = structuredClone(defaultBracketState);
  chosen.r32.left[0].home = { name: 'E1' };
  chosen.r32.left[0].away = { name: 'B3' };
  chosen.r32.left[1].away = { name: 'A3' };
  chosen.r16.left[0].home = { name: 'B3' };
  await open(chosen);
  expect(slotOf('E1')).toBe('B3');
  expect(await screen.findByText('No juegan ese cruce: B3, A3.')).toBeVisible();

  // A3 aún ocupa otro hueco: no se pone dos veces.
  pick(/^Cambiar equipo: B3/, 'Quitar');
  expect(slotOf('E1')).toMatch(/^3º /);
  expect(current.r16.left[0].home).toBeNull();
  pick(/^Cambiar equipo: A3/, 'Quitar');
  await waitFor(() => expect(slotOf('E1')).toBe('A3'));
  expect(slotOf('I1')).toBe('C3');
  expect(screen.queryByText(/ese cruce/)).not.toBeInTheDocument();
});

it('si se corrige quién pasa, cambian solos los que puso la app; lo elegido se conserva y se dice', async () => {
  // A1 ya está elegido para octavos; lo demás lo pone la app.
  const chosen = structuredClone(defaultBracketState);
  chosen.r16.right[1].home = { name: 'A1' };
  await open(chosen);
  const fixed = structuredClone(groupStandings);
  for (const g of ['A', 'E'])
    fixed[g] = { [`${g}1`]: standing({ status: 2 }), [`${g}2`]: standing({ status: 1 }) };
  const [firstE, firstA] = [slots().indexOf('E1'), slots().indexOf('A1')];
  const secondE = slots().indexOf('E2');
  useTournamentData.mockReturnValue({ groupOdds, groupStandings: fixed } as never);
  pick(EMPTY, 'B3');
  await waitFor(() => expect(slots()[firstE]).toBe('E2'));
  expect(slots()[secondE]).toBe('E1');
  expect(slots()[firstA]).toBe('A1');
  expect(await screen.findByText('No juegan ese cruce: A2, A1.')).toBeVisible();
});

it('con la porra enviada, una corrección no cambia nada y se dice', async () => {
  vi.mocked(api.createPrediction).mockResolvedValue({ chosenAt: 5 } as never);
  drawnThirds();
  await open();
  for (let left = 6; left > 0; left--) pick(EMPTY, options(EMPTY)[0].textContent!);
  fireEvent.change(screen.getByLabelText('Nombre de la porra'), { target: { value: 'Mía' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Guardar porra' }));
  });
  expect(api.createPrediction).toHaveBeenCalledTimes(1);
  const before = slots();
  const fixed = structuredClone(groupStandings);
  fixed.E = { E1: standing({ status: 2 }), E2: standing({ status: 1 }) };
  useTournamentData.mockReturnValue({ groupOdds, groupStandings: fixed } as never);
  fireEvent.change(screen.getByLabelText('Nombre de la porra'), { target: { value: 'Otra' } });
  expect(await screen.findByText('No juegan ese cruce: E1, E2.')).toBeVisible();
  expect(slots()).toEqual(before);
});

it('un equipo puesto de tercero que ya pasa por otro hueco se dice, aunque ese cruce no se sepa', async () => {
  const chosen = structuredClone(defaultBracketState);
  chosen.r32.left[0].home = { name: 'E1' };
  chosen.r32.left[0].away = { name: 'A2' };
  await open(chosen);
  expect(await screen.findByText('No juega ese cruce: A2.')).toBeVisible();
  pick(/^Cambiar equipo: A2/, 'Quitar');
  await waitFor(() => expect(slots()).toContain('A2'));
  expect(slotOf('E1')).toMatch(/^3º /);
  expect(screen.queryByText(/ese cruce/)).not.toBeInTheDocument();
});

it('al elegir o quitar un equipo, el foco se queda en su hueco', async () => {
  drawnThirds();
  const chosen = structuredClone(defaultBracketState);
  chosen.r32.left[0].away = { name: 'B3' };
  await open(chosen);
  pick(EMPTY, 'D3');
  expect(document.activeElement).toHaveAccessibleName(/^Cambiar equipo: D3/);
  // Al quitarlo entra el oficial y el desplegable desaparece.
  pick(/^Cambiar equipo: B3/, 'Quitar');
  expect(document.activeElement).toHaveTextContent('A3');
});

it.each(['KNOCKOUTS_ONLY', 'FULL_BRACKET'])(
  'cerrada y sin porra (%s), dice que está cerrada en vez de dejar rellenarla',
  async (activeGroupPoolFormat) => {
    const league = {
      ...appState(),
      activeGroupPoolFormat,
      activeGroupIsLocked: true,
      activeGroupLockDate: '2026-06-11T21:00:00+02:00',
    } as AppState;
    appState.mockImplementation(() => league);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Page start={defaultBracketState} />
      </QueryClientProvider>,
      { wrapper: MemoryRouter },
    );
    expect(await screen.findByText('Predicción cerrada')).toBeVisible();
    expect(screen.getByText(/^Se cerró el 11 de junio/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver resultados' })).toHaveAttribute(
      'href',
      '/bracket',
    );
    expect(screen.queryByText(/^Paso \d/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Seleccionar|Guardar/ })).not.toBeInTheDocument();
  },
);

it('cerrada sin haberla enviado, dice que no cuenta y no deja tocarla; si reabre, sigue ahí', async () => {
  markBracketEdited('10', '7');
  const league = { ...appState(), activeGroupIsLocked: true } as AppState;
  appState.mockImplementation(() => league);
  const touched = structuredClone(defaultBracketState);
  touched.r16.left[0].home = { name: 'E1' };
  const page = (
    <QueryClientProvider client={new QueryClient()}>
      <Page start={touched} />
    </QueryClientProvider>
  );
  const { rerender } = render(page, { wrapper: MemoryRouter });
  expect(await screen.findByText('No se guardó a tiempo: no cuenta.')).toBeVisible();
  expect(screen.getByText('Predicción cerrada')).toBeVisible();
  expect(screen.queryAllByRole('button')).toEqual([]);

  appState.mockImplementation(() => ({ ...league, activeGroupIsLocked: false }));
  rerender(<div>{page}</div>);
  expect(await screen.findByRole('button', { name: 'Guardar porra' })).toBeEnabled();
  expect(current.r16.left[0].home?.name).toBe('E1');
});
