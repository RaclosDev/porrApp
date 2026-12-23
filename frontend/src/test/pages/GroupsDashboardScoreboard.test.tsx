import { appState } from '../context/leagueDataMock';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import GroupsDashboard from '../../pages/GroupsDashboard';
import { fetchCompetitions, fetchMyGroups, fetchMyLeagueSummaries } from '../../services/api';
import { fetchBoardLeagues } from '../../services/endpoints/board';
import { appStateWith, group } from '../context/fixtures';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', async (original) => ({
  ...(await original<typeof import('../../services/api')>()),
  fetchMyGroups: vi.fn(),
  fetchMyLeagueSummaries: vi.fn(),
  fetchCompetitions: vi.fn(),
}));
vi.mock('../../services/endpoints/board', async (original) => ({
  ...(await original<typeof import('../../services/endpoints/board')>()),
  fetchBoardLeagues: vi.fn(),
}));

const showMyLeagues = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <GroupsDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  appState.mockReturnValue(
    appStateWith({ isAuthenticated: true, userId: '1', userName: 'Ana', activeGroupId: '1' }),
  );
  vi.mocked(fetchCompetitions).mockResolvedValue([]);
  vi.mocked(fetchMyLeagueSummaries).mockResolvedValue([]);
});

it('una liga de juegos de mesa sale una sola vez, con la misma tarjeta que las demás', async () => {
  // El servidor la manda en las dos listas: como liga del usuario y como marcador.
  vi.mocked(fetchMyGroups).mockResolvedValue([
    group({ id: 1, name: 'Peña de LaLiga' }),
    group({ id: 9, name: 'Mus de los jueves', kind: 'SCOREBOARD', competitionName: null }),
  ]);
  vi.mocked(fetchBoardLeagues).mockResolvedValue([
    { id: 9, name: 'Mus de los jueves', admin: true, players: 4, matches: 12, playing: 0 },
  ]);
  showMyLeagues();

  const scoreboard = await screen.findByRole('button', { name: 'Abrir Mus de los jueves' });
  expect(await screen.findByText('Peña de LaLiga')).toBeInTheDocument();
  expect(screen.getAllByText('Mus de los jueves')).toHaveLength(1);
  // Lo suyo en vez del puesto: cuántos juegan y cuánto se ha jugado.
  expect(await within(scoreboard).findByText('4 jugadores · 12 partidas')).toBeInTheDocument();
  expect(within(scoreboard).getByText(/Juegos de mesa/)).toBeInTheDocument();
});

it('con solo una liga de juegos de mesa no enseña el aviso de «sin ligas»', async () => {
  vi.mocked(fetchMyGroups).mockResolvedValue([
    group({ id: 9, name: 'Mus de los jueves', kind: 'SCOREBOARD', competitionName: null }),
  ]);
  vi.mocked(fetchBoardLeagues).mockResolvedValue([
    { id: 9, name: 'Mus de los jueves', admin: true, players: 4, matches: 12, playing: 0 },
  ]);
  showMyLeagues();

  expect(
    await screen.findByRole('button', { name: 'Abrir Mus de los jueves' }),
  ).toBeInTheDocument();
  expect(screen.getAllByText('Mus de los jueves')).toHaveLength(1);
});

it('una liga de póker dice cuándo es el próximo torneo, o que ya se juega', async () => {
  const summary = { rank: null, points: null, participants: 0, pendingPredictions: 0 };
  vi.mocked(fetchMyGroups).mockResolvedValue([
    group({ id: 3, name: 'Timba', kind: 'POKER', competitionName: null }),
    group({ id: 4, name: 'Casino', kind: 'POKER', competitionName: null }),
  ]);
  vi.mocked(fetchBoardLeagues).mockResolvedValue([]);
  vi.mocked(fetchMyLeagueSummaries).mockResolvedValue([
    { ...summary, groupId: 3, nextPoker: { date: '2026-12-30', time: '21:00', playing: false } },
    { ...summary, groupId: 4, nextPoker: { date: '2026-12-23', time: null, playing: true } },
  ]);
  showMyLeagues();

  const timba = await screen.findByRole('button', { name: 'Abrir Timba' });
  expect(await within(timba).findByText('Mié, 30 dic · 21:00')).toBeInTheDocument();
  expect(
    within(screen.getByRole('button', { name: 'Abrir Casino' })).getByText('En juego'),
  ).toBeInTheDocument();
});

it('Escape cierra el código y devuelve el foco al botón que lo abrió', async () => {
  vi.mocked(fetchMyGroups).mockResolvedValue([
    group({ id: 3, name: 'Timba', kind: 'POKER', competitionName: null }),
  ]);
  vi.mocked(fetchBoardLeagues).mockResolvedValue([]);
  showMyLeagues();
  await screen.findByRole('button', { name: 'Abrir Timba' });
  const join = screen.getByRole('button', { name: 'Unirse con código' });
  join.focus();
  fireEvent.click(join);
  expect(screen.getByLabelText('Código de invitación')).toHaveFocus();

  fireEvent.keyDown(window, { key: 'Escape' });

  expect(screen.queryByLabelText('Código de invitación')).not.toBeInTheDocument();
  expect(join).toHaveFocus();
});

it('sin ligas, crear y unirse salen una sola vez y el código deja el cursor puesto', async () => {
  vi.mocked(fetchMyGroups).mockResolvedValue([]);
  vi.mocked(fetchBoardLeagues).mockResolvedValue([]);
  showMyLeagues();

  expect(await screen.findByText('Aún no tienes liga')).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: /Crear/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Unirse con código' }));
  expect(screen.getByLabelText('Código de invitación')).toHaveFocus();
  // Al cerrarlo vuelve la tarjeta.
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  expect(screen.getByText('Aún no tienes liga')).toBeInTheDocument();
});
