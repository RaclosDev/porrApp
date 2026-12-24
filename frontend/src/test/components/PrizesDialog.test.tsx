import { appState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import PrizesDialog from '../../components/league/prizes/PrizesDialog';
import type { Group } from '../../types/api';

const api = vi.hoisted(() => ({
  fetchLeaguePrizes: vi.fn(),
  saveLeaguePrizes: vi.fn(),
  removeLeaguePrizes: vi.fn(),
  fetchMyLeagueSummaries: vi.fn(),
  fetchGroupMembers: vi.fn(),
}));
const row = (id: number, name: string) => ({ id, userId: id, name, total: 0, pending: false });
const day = (number: number, finished: boolean, pointsByPrediction: Record<string, number>) => ({
  label: `Jornada ${number}`,
  date: finished ? '2020-01-01T20:00:00' : '2999-01-01T20:00:00',
  finished,
  current: number === 2,
  matchCount: 10,
  pointsByPrediction,
});

vi.mock('../../services/api', async (original) => ({ ...(await original<object>()), ...api }));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(
  () =>
    ({
      leaderboardData: [row(1, 'Ana'), row(2, 'Luis')],
      leaderboardMatchdays: [day(1, true, { 1: 9 }), day(2, false, {})],
      loadingLeaderboard: false,
      leagueKind: 'matchday',
      isAuthenticated: false,
    }) as never,
);

const defaultState = appState.getMockImplementation()!;

const league = { id: 9, name: 'Porra', poolFormat: 'MATCH_DAY' } as Group;
const config = {
  feeCents: 500,
  roundsPerPayment: 2,
  fromRound: null,
  toRound: null,
  roundPercent: 100,
  shares: [100],
  excluded: {},
};
const setup = (administers: boolean) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PrizesDialog league={league} administers={administers} onClose={vi.fn()} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchGroupMembers.mockResolvedValue([]);
  api.saveLeaguePrizes.mockImplementation((_id, saved) => Promise.resolve({ config: saved }));
});

it('quien administra pone los premios y ve quién va ganando', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config: null });
  setup(true);
  const save = await screen.findByRole('button', { name: 'Guardar' });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Cuota por persona'), { target: { value: '1,50' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Cada jornada', selected: false }));
  fireEvent.click(save);
  await waitFor(() =>
    expect(api.saveLeaguePrizes).toHaveBeenCalledWith(9, {
      ...config,
      feeCents: 150,
      roundsPerPayment: 1,
      fromRound: 'Jornada 2',
    }),
  );
  expect(await screen.findByText('Bote')).toBeInTheDocument();
});

it('un miembro ve los premios sin poder cambiarlos', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config });
  setup(false);
  const winning = await screen.findByRole('region', { name: 'Quién va ganando' });
  expect(within(winning).getByText('Ana')).toBeInTheDocument();
  expect(within(winning).getByText(/^5\s€$/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Configurar los premios' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /elegir quién juega/ })).not.toBeInTheDocument();
});

it('quien administra quita del bote a quien no juega', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config });
  setup(true);
  fireEvent.click(await screen.findByRole('button', { name: /elegir quién juega/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Luis' }));
  fireEvent.click(screen.getByRole('button', { name: 'Guardar (1)' }));
  await waitFor(() =>
    expect(api.saveLeaguePrizes).toHaveBeenCalledWith(9, {
      ...config,
      excluded: { 'Jornada 1': ['u2'] },
    }),
  );
});

it('sin premios puestos, un miembro lo ve dicho', async () => {
  api.fetchLeaguePrizes.mockResolvedValue({ config: null });
  setup(false);
  expect(await screen.findByText(/todavía no ha puesto premios/)).toBeInTheDocument();
});

it('un empate que no se puede partir igual enseña lo que cobra cada uno, sin «c/u»', async () => {
  const state = defaultState();
  appState.mockImplementation(() => ({
    ...state,
    leaderboardData: [row(1, 'Ana'), row(2, 'Luis'), row(3, 'Sara')] as never,
    leaderboardMatchdays: [day(1, true, { 1: 9, 2: 9 })],
  }));
  api.fetchLeaguePrizes.mockResolvedValue({ config: { ...config, feeCents: 101 } });
  setup(false);
  const prizes = await screen.findByRole('list', { name: 'Premios' });
  expect(within(prizes).getByText(/^1,52\s€ \/ 1,51\s€$/)).toBeInTheDocument();
  appState.mockImplementation(defaultState);
});
