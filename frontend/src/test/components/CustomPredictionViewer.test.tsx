import { appState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import CustomPredictionViewer from '../../components/CustomPredictionViewer';
import { fetchPrediction } from '../../services/api';
import { ApiError } from '../../services/apiError';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', async (original) => ({
  ...(await original<object>()),
  fetchPrediction: vi.fn(),
}));
appState.mockImplementation(
  () => ({ activeGroupId: null, activeGroupSeasonPhases: [], allGames: [] }) as never,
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
  expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
});

it('con cualquier otro fallo se puede reintentar', async () => {
  show(new ApiError(500, 'Error'));
  expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
});
