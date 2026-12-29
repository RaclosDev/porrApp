import { appState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import CustomPredictionViewer from '../../components/CustomPredictionViewer';
import { fetchCustomLockState, fetchPrediction } from '../../services/api';
import { ApiError } from '../../services/apiError';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', async (original) => ({
  ...(await original<object>()),
  fetchPrediction: vi.fn(),
  fetchCustomLockState: vi.fn(),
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
