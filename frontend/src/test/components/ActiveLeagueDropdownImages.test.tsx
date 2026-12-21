import { appState } from '../context/leagueDataMock';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ActiveLeagueDropdown from '../../components/ActiveLeagueDropdown';

vi.mock('../../services/endpoints/board', () => ({
  fetchBoardLeagues: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(
  () =>
    ({
      activeGroupId: 1,
      activeGroupName: 'Peña Madridista',
      activeCompetitionName: 'LaLiga EA Sports',
      activeCompetitionFormatType: 'LEAGUE',
      userGroups: [
        {
          id: 1,
          name: 'Peña Madridista',
          competitionName: 'LaLiga',
          imageUrl: '/api/groups/1/image?v=9',
        },
        { id: 2, name: 'Sin imagen', competitionName: 'FIFA World Cup 2026' },
      ],
      changeGroup: vi.fn(),
      isAuthenticated: true,
      userGroupsLoaded: true,
    }) as never,
);

describe('ActiveLeagueDropdown con imágenes de liga', () => {
  it('muestra la imagen de la liga activa y de cada liga del selector, con su monograma como respaldo', () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ActiveLeagueDropdown />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(container.querySelector('img')).toHaveAttribute('src', '/api/groups/1/image?v=9');

    fireEvent.click(screen.getByRole('button', { name: /Peña Madridista/i }));
    // La activa solo en el botón: la lista enseña las demás («Sin imagen», con su monograma).
    expect(container.querySelectorAll('img').length).toBe(1);
    expect(screen.getByText('Sin imagen')).toBeInTheDocument();
    expect(screen.getByText('S')).toBeInTheDocument(); // monograma de «Sin imagen»
  });
});
