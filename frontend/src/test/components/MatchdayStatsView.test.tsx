import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MatchdayStatsView from '../../components/insights/MatchdayStatsView';
import { fetchMatchdayStats } from '../../services/api';
import { appStateWith } from '../context/fixtures';
import { appState } from '../context/leagueDataMock';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api');

const EMPTY = 'Todavía no hay partidos que mostrar';

describe('MatchdayStatsView', () => {
  beforeEach(() => {
    appState.mockReturnValue(appStateWith({ activeGroupId: '7' }));
  });

  it('el fallo de la primera carga se reintenta; el de una relectura no quita lo que se ve', async () => {
    vi.mocked(fetchMatchdayStats).mockRejectedValue(new Error('Servidor ocupado'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <MatchdayStatsView groupId="7" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    vi.mocked(fetchMatchdayStats).mockResolvedValue({ members: 3, matches: [] });
    fireEvent.click(retry);
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    // Con margen se ven antes de empezar.
    expect(screen.getByText('Se ven cuando se cierra cada partido.')).toBeInTheDocument();

    vi.mocked(fetchMatchdayStats).mockRejectedValue(new Error('Servidor ocupado'));
    await act(async () => {
      await client.invalidateQueries();
      // React Query avisa a la pantalla en el siguiente turno.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});
