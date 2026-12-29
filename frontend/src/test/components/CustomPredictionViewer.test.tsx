import { appState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import CustomPredictionViewer from '../../components/CustomPredictionViewer';
import { fetchCustomLockState, fetchCustomTeams, fetchPrediction } from '../../services/api';
import { queryKeys } from '../../services/queryKeys';
import { ApiError } from '../../services/apiError';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', async (original) => ({
  ...(await original<object>()),
  fetchPrediction: vi.fn(),
  fetchCustomLockState: vi.fn(),
  fetchCustomTeams: vi.fn(),
}));
appState.mockImplementation(
  () =>
    ({
      activeGroupId: null,
      userId: '7',
      activeGroupSeasonPhases: [],
      allGames: [],
      leaderboardData: [
        { id: 4, userId: 8, name: 'Luis' },
        { id: 5, userId: 7, name: 'Ana' },
      ],
    }) as never,
);

const show = (error: Error) => {
  vi.mocked(fetchPrediction).mockRejectedValue(error);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomPredictionViewer predictionId={4} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
};

it('antes del cierre dice cuándo se verá, sin «Reintentar»', async () => {
  show(new ApiError(403, 'Ocultas'));
  expect(await screen.findByText('Se verán cuando se cierre')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Porra de Luis' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
});

it('con cualquier otro fallo se puede reintentar', async () => {
  show(new ApiError(500, 'Error'));
  expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
});

it.each([
  [4, 'Aún oculto'],
  [5, 'Sin elegir'],
])('lo que falta en la porra %i se dice «%s»: en la propia nada está oculto', async (id, text) => {
  vi.mocked(fetchPrediction).mockResolvedValue({ customRounds: [[null]] } as never);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomPredictionViewer predictionId={id} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(text)).toBeInTheDocument();
});

it('en la de otro, lo cerrado y vacío es «Sin elegir» y lo abierto sigue oculto', async () => {
  const state = appState.getMockImplementation()!;
  appState.mockImplementation(() => ({ ...state(), activeGroupId: '10' }) as never);
  vi.mocked(fetchCustomLockState).mockResolvedValue({
    mode: 'PER_MATCH',
    lockedPicks: [[true, false, true]],
    lockedGroups: [],
    anyLocked: true,
    fullyLocked: false,
  } as never);
  vi.mocked(fetchPrediction).mockResolvedValue({ customRounds: [[null, null, 'Rayo']] } as never);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomPredictionViewer predictionId={4} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Sin elegir')).toBeInTheDocument();
  expect(screen.getAllByText('Aún oculto')).toHaveLength(1);
  expect(screen.getByText('Rayo')).toBeInTheDocument();
  appState.mockImplementation(state);
});

it.each([true, false])(
  'temporada con las zonas cerradas (%s): dice cuáles acertó',
  async (locked) => {
    const state = appState.getMockImplementation()!;
    appState.mockImplementation(
      () =>
        ({
          ...state(),
          activeGroupId: '10',
          leagueKind: 'season',
          activeGroupSeasonPhases: ['STANDINGS'],
        }) as never,
    );
    const finals = ['direct', 'out', 'playoff', 'out'];
    const client = new QueryClient();
    client.setQueryData(queryKeys.seasonStandings('10'), {
      lockAt: null,
      locked,
      tables: [
        {
          key: '',
          title: null,
          teams: ['Betis', 'Porto', 'Lille', 'Ajax'].map((name, index) => ({
            id: index + 1,
            name,
            shortName: null,
            logo: null,
            rank: index + 1,
            finalZone: finals[index],
          })),
          zones: [
            { key: 'direct', label: 'Octavos', tone: 'top', places: 1 },
            { key: 'playoff', label: 'Playoff', tone: 'middle', places: 1 },
          ],
          deducedZone: { key: 'out', label: 'Eliminado', tone: 'bottom', places: 2 },
        },
      ],
    });
    vi.mocked(fetchPrediction).mockResolvedValue({
      standings: { '': { direct: [1], playoff: [2] } },
    } as never);
    render(
      <QueryClientProvider client={client}>
        <CustomPredictionViewer predictionId={4} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    await screen.findByText('Betis');
    const rows = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(rows).toEqual(
      locked
        ? ['BetisAcertado', 'PortoFallado', 'LilleFallado', 'AjaxAcertado']
        : ['Betis', 'Porto'],
    );
    appState.mockImplementation(state);
  },
);

it('temporada: las zonas ajenas aún ocultas se ven al cerrarse, no al empezar', async () => {
  const state = appState.getMockImplementation()!;
  appState.mockImplementation(
    () =>
      ({
        ...state(),
        activeGroupId: '10',
        leagueKind: 'season',
        activeGroupSeasonPhases: ['STANDINGS'],
      }) as never,
  );
  const client = new QueryClient();
  client.setQueryData(queryKeys.seasonStandings('10'), { lockAt: null, locked: false, tables: [] });
  vi.mocked(fetchPrediction).mockResolvedValue({ standings: null } as never);
  render(
    <QueryClientProvider client={client}>
      <CustomPredictionViewer predictionId={4} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Se verá cuando se cierre.')).toBeInTheDocument();
  appState.mockImplementation(state);
});

it('cuadro completo ajeno: un grupo que no llega sale como «Aún oculto»', async () => {
  const state = appState.getMockImplementation()!;
  appState.mockImplementation(
    () =>
      ({
        ...state(),
        activeGroupId: '10',
        activeGroupCustomCompetition: true,
        activeGroupPoolFormat: 'FULL_BRACKET',
      }) as never,
  );
  vi.mocked(fetchCustomTeams).mockResolvedValue([
    { name: 'Rayo', groupName: 'A' },
    { name: 'Betis', groupName: 'B' },
  ] as never);
  vi.mocked(fetchCustomLockState).mockResolvedValue({
    mode: 'FIXED_DATE',
    lockedPicks: [],
    lockedGroups: ['A'],
    anyLocked: false,
    fullyLocked: false,
  } as never);
  vi.mocked(fetchPrediction).mockResolvedValue({ groups: { A: ['Rayo'] } } as never);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomPredictionViewer predictionId={4} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Rayo')).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'Grupo B' })).toBeInTheDocument();
  expect(screen.getAllByText('Aún oculto')).toHaveLength(1);
  expect(screen.queryByText('Betis')).toBeNull();
  appState.mockImplementation(state);
});

it('una ronda entera sin elegir lo dice, también si falta al final; la porra vacía, igual', async () => {
  const state = appState.getMockImplementation()!;
  appState.mockImplementation(
    () => ({ ...state(), activeGroupId: '10', leagueKind: 'knockoutDraw' }) as never,
  );
  const tie = { home: 'Rayo', away: 'Betis', winner: null, matchIds: [1] };
  const round = (name: string) => ({ round: name, drawn: true, expectedTies: 1, ties: [tie] });
  vi.mocked(fetchCustomLockState).mockResolvedValue({
    mode: 'PER_ROUND',
    lockedPicks: [[true], [true], [true], [false]],
    lockedGroups: [],
    anyLocked: true,
    fullyLocked: false,
    knockoutRounds: ['r16', 'qf', 'sf', 'final'].map(round),
  } as never);
  const open = (customRounds: unknown, id = 4) => {
    cleanup();
    vi.mocked(fetchPrediction).mockResolvedValue({ customRounds } as never);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CustomPredictionViewer predictionId={id} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
  };
  open([[], ['Rayo']]);
  expect(await screen.findByText('Semifinales')).toBeInTheDocument();
  expect(screen.getAllByText('Sin elegir')).toHaveLength(2);
  expect(screen.queryByText('Final')).not.toBeInTheDocument();

  open([[], ['Rayo'], ['Rayo'], []]);
  expect(await screen.findByText('Aún oculto')).toBeInTheDocument();

  vi.mocked(fetchCustomLockState).mockResolvedValue({
    mode: 'PER_ROUND',
    lockedPicks: [[false]],
    lockedGroups: [],
    anyLocked: false,
    fullyLocked: false,
    knockoutRounds: [round('r16')],
  } as never);
  open([], 5);
  expect(await screen.findByText('Sin elegir')).toBeInTheDocument();
  appState.mockImplementation(state);
});

it('los cruces que salieron después de elegir también se ven, sin elegir', async () => {
  const state = appState.getMockImplementation()!;
  appState.mockImplementation(
    () => ({ ...state(), activeGroupId: '10', leagueKind: 'knockoutDraw' }) as never,
  );
  const tie = (home: string, away: string) => ({ home, away, winner: null, matchIds: [1] });
  vi.mocked(fetchCustomLockState).mockResolvedValue({
    mode: 'PER_MATCH',
    lockedPicks: [[true, true, false]],
    lockedGroups: [],
    anyLocked: true,
    fullyLocked: false,
    knockoutRounds: [
      {
        round: 'qf',
        drawn: true,
        expectedTies: 4,
        bestOf: 7,
        ties: [tie('Knicks', 'Sixers'), tie('Pistons', 'Cavs'), tie('Spurs', 'Wolves')],
      },
    ],
  } as never);
  vi.mocked(fetchPrediction).mockResolvedValue({ customRounds: [['Knicks']] } as never);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomPredictionViewer predictionId={4} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  expect((await screen.findByText('Pistons – Cavs')).closest('li')).toHaveTextContent('Sin elegir');
  expect(screen.getByText('Spurs – Wolves').closest('li')).toHaveTextContent('Aún oculto');
  appState.mockImplementation(state);
});
