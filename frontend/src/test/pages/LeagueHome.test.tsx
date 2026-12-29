import { appState, type AppState } from '../context/leagueDataMock';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Home from '../../pages/Home';
import * as api from '../../services/api';
import { appStateWith } from '../context/fixtures';
import type { Match } from '../../types/api';

vi.mock('../../services/api');
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

let id = 1;
const match = (fields: Partial<Match>) =>
  ({
    id: id++,
    home: 'Local',
    away: 'Visitante',
    home_team_id: 1,
    away_team_id: 2,
    finished: false,
    status: 'SCHEDULED',
    round: 'group',
    groupName: null,
    home_score: null,
    away_score: null,
    date: '2030-06-01T18:00:00Z',
    ...fields,
  }) as Match;

const players = ['Ana', 'Bea', 'Carla', 'Dani', 'Eva', 'Fran'].map((name, index) => ({
  id: index + 1,
  userId: index + 1,
  name,
  total: 60 - index * 10,
}));

const renderHome = (fields: Partial<AppState>) => {
  appState.mockReturnValue(
    appStateWith({
      activeGroupId: '10',
      activeGroupName: 'Liga de amigos',
      leaderboardData: players as AppState['leaderboardData'],
      ...fields,
    }),
  );
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('league home', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchMatchVoters).mockResolvedValue([]);
    id = 1;
  });

  it('keeps every panel as a skeleton until the ranking and the matches arrive', () => {
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      loadingLeaderboard: true,
    });

    // La cabecera de la liga ya se sabe; los paneles aparecen todos a la vez, no uno a uno.
    expect(screen.getByRole('heading', { name: 'Liga de amigos' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Cargando la liga' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Top del ranking' })).not.toBeInTheDocument();
    expect(screen.queryByText('Aún no hay puntuaciones')).not.toBeInTheDocument();
  });

  it('shows the top five of the ranking with plain positions, without medals', () => {
    renderHome({ leagueKind: 'matchday', activeGroupPoolFormat: 'MATCH_DAY' });
    const ranking = screen.getByRole('list', { name: 'Top del ranking' });
    const rows = within(ranking).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    rows.forEach((row, index) => expect(row).toHaveTextContent(new RegExp(`^${index + 1}`)));
    expect(ranking).not.toHaveTextContent(/🥇|🥈|🥉|º/);
  });

  it('gives tied participants the same position, also before they have a prediction', () => {
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      leaderboardData: [
        { id: 1, userId: 7, name: 'Ana', total: 0 },
        { id: null, userId: 8, name: 'Bea', total: 0 },
        { id: null, userId: 9, name: 'Carla', total: 0 },
      ] as AppState['leaderboardData'],
    });
    const rows = within(screen.getByRole('list', { name: 'Top del ranking' })).getAllByRole(
      'listitem',
    );
    rows.forEach((row) => expect(row).toHaveTextContent(/^1/));
  });

  it('quien debe la cuota sale sin puesto ni puntos, como en el ranking', () => {
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      leaderboardData: [
        { id: 1, userId: 8, name: 'Bea', total: 460, pending: true },
        { id: 2, userId: 9, name: 'Carla', total: 30 },
      ] as AppState['leaderboardData'],
    });
    const ranking = screen.getByRole('list', { name: 'Top del ranking' });
    expect(ranking).toHaveTextContent('30');
    expect(ranking).not.toHaveTextContent('460');
  });

  it('explains the empty ranking while you are alone in the league and without points', () => {
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      leaderboardData: [{ id: 1, userId: 7, name: 'Ana', total: 0 }] as AppState['leaderboardData'],
    });
    expect(screen.queryByRole('list', { name: 'Top del ranking' })).not.toBeInTheDocument();
    expect(screen.getByText('Aún no hay puntuaciones')).toBeInTheDocument();
    expect(
      screen.getByText('El ranking se llena con los primeros resultados.'),
    ).toBeInTheDocument();
  });

  it('gives a bracket league the same home, with upcoming matches instead of the bracket', () => {
    renderHome({
      leagueKind: 'groupStage',
      activeCompetitionExternalId: 'fifa.world',
      allGames: [
        match({
          home: 'España',
          away: 'Japón',
          groupName: 'A',
          finished: true,
          home_score: 2,
          away_score: 0,
        }),
        match({ home: 'Brasil', away: 'Chile', groupName: 'B', date: '2030-06-03T18:00:00Z' }),
        match({
          home: 'Francia',
          away: 'Perú',
          groupName: 'C',
          status: 'LIVE',
          date: '2030-06-04T18:00:00Z',
        }),
      ],
    });
    expect(screen.getByRole('heading', { name: 'Liga de amigos' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Próximos partidos' })).toBeInTheDocument();
    const cards = screen.getAllByRole('button', { name: /ver resultados$/ });
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      'Francia contra Perú, ver resultados',
      'Brasil contra Chile, ver resultados',
    ]);
    expect(screen.getByRole('list', { name: 'Top del ranking' })).toBeInTheDocument();
  });

  it('shows the swiss stage as the team table of an official tournament', () => {
    renderHome({
      leagueKind: 'ownBracket',
      activeCompetitionExternalId: 'lol.worlds',
      allGames: [
        match({
          home: 'T1',
          away: 'G2',
          finished: true,
          homeScore: 2,
          awayScore: 0,
          round: 'group',
        }),
        match({ home: 'KC', away: 'FNC', round: 'qf', date: '2030-06-05T18:00:00Z' }),
      ],
    });
    const table = screen.getByRole('list', { name: 'Fase suiza' });
    expect(within(table).getAllByRole('listitem')[0]).toHaveTextContent('1T11-0');
  });

  it('keeps the league table for matchday leagues', async () => {
    vi.mocked(api.fetchCompetitionStandings).mockResolvedValue([
      { rank: 1, teamName: 'Betis', teamLogo: null, gamesPlayed: 3, points: 9 },
      { rank: 2, teamName: 'Sevilla', teamLogo: null, gamesPlayed: 3, points: 6 },
    ] as Awaited<ReturnType<typeof api.fetchCompetitionStandings>>);
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      activeCompetitionId: 5,
    });
    const table = await screen.findByRole('list', { name: 'Tabla' });
    expect(within(table).getAllByRole('listitem')[1]).toHaveTextContent('2Sevilla3 PJ6 pts');
  });

  it('invites the group from the home while the creator is alone in the league', async () => {
    vi.mocked(api.fetchMyLeagueSummaries).mockResolvedValue([
      { groupId: 10, rank: 1, points: 0, participants: 1, pendingPredictions: 3 },
    ]);
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      isAuthenticated: true,
      userGroups: [
        { id: 10, name: 'Liga de amigos', joinCode: 'ABC123' },
      ] as AppState['userGroups'],
    });
    expect(await screen.findByRole('heading', { name: 'Invita a tu grupo' })).toBeInTheDocument();
    // La tarjeta abre la misma hoja de invitar que la cabecera, no una segunda versión.
    const card = screen.getByRole('heading', { name: 'Invita a tu grupo' }).closest('section')!;
    fireEvent.click(within(card).getByRole('button', { name: 'Invitar' }));
    const sheet = await screen.findByRole('dialog', { name: 'Invitar a la liga' });
    expect(within(sheet).getByRole('button', { name: 'Copiar el código ABC123' })).toBeVisible();
    expect(within(sheet).getByRole('button', { name: 'WhatsApp' })).toBeInTheDocument();
  });

  it('con cuota, invita al grupo mientras solo está quien la creó, aunque no haya pagado', async () => {
    vi.mocked(api.fetchMyLeagueSummaries).mockResolvedValue([
      { groupId: 10, rank: null, points: 0, participants: 0, pendingPredictions: 3 },
    ]);
    const paidLeague = {
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      isAuthenticated: true,
      userGroups: [
        { id: 10, name: 'Liga de amigos', joinCode: 'ABC123', entryFee: true },
      ] as AppState['userGroups'],
    } as const;
    const ana = { id: 1, userId: 7, name: 'Ana', total: 0, pending: true };
    const { unmount } = renderHome({
      ...paidLeague,
      leaderboardData: [ana] as AppState['leaderboardData'],
    });
    expect(await screen.findByRole('heading', { name: 'Invita a tu grupo' })).toBeInTheDocument();
    unmount();

    // Con más gente dentro, aunque nadie haya pagado, ya no está solo.
    renderHome({
      ...paidLeague,
      leaderboardData: [
        ana,
        { id: 2, userId: 8, name: 'Bea', total: 0, pending: true },
      ] as AppState['leaderboardData'],
    });
    await screen.findByRole('list', { name: 'Top del ranking' });
    expect(screen.queryByRole('heading', { name: 'Invita a tu grupo' })).not.toBeInTheDocument();
  });

  it.each([
    ['once friends have joined', { participants: 4 }],
    ['in a finished league', { participants: 1, finished: true }],
  ])('does not ask to invite %s', async (_, extra) => {
    vi.mocked(api.fetchMyLeagueSummaries).mockResolvedValue([
      { groupId: 10, rank: 1, points: 0, pendingPredictions: 0, ...extra },
    ]);
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      isAuthenticated: true,
      userGroups: [
        { id: 10, name: 'Liga de amigos', joinCode: 'ABC123' },
      ] as AppState['userGroups'],
    });
    await screen.findByRole('list', { name: 'Top del ranking' });
    expect(screen.queryByRole('heading', { name: 'Invita a tu grupo' })).not.toBeInTheDocument();
  });

  it('en superviviente, a quien está eliminado no se le pide predecir', async () => {
    vi.mocked(api.fetchMyLeagueSummaries).mockResolvedValue([
      { groupId: 10, rank: 1, points: 0, participants: 4, pendingPredictions: 1 },
    ]);
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'SURVIVOR',
      isAuthenticated: true,
      userId: '2',
      activeCompetitionId: 5,
      allGames: [match({ round: 'Jornada 5' })],
      leaderboardData: players.map((p) => ({ ...p, eliminated: p.userId === 2 })) as never,
    });
    expect(await screen.findByText('Eliminado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Predecir \d/ })).not.toBeInTheDocument();
  });

  it.each([
    ['faltan por predecir', { pendingPredictions: 20, completed: false }, 'Predecir 20'],
    ['no se predijo nada y ya no se puede', { pendingPredictions: 0, completed: false }, null],
    ['está predicha', { pendingPredictions: 0, completed: true }, 'Todo completado'],
  ])('si la jornada %s, Inicio dice lo del resumen', async (_, summary, text) => {
    vi.mocked(api.fetchMyLeagueSummaries).mockResolvedValue([
      { groupId: 10, rank: 1, points: 0, participants: 4, ...summary },
    ]);
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      isAuthenticated: true,
      userId: '2',
      activeCompetitionId: 5,
      allGames: [match({ round: 'Jornada 5' })],
    });

    await screen.findByText('Tu puesto');
    expect(screen.queryByText('Todo completado') !== null).toBe(text === 'Todo completado');
    expect(screen.queryByRole('button', { name: 'Predecir 20' }) !== null).toBe(
      text === 'Predecir 20',
    );
  });

  it('shows the closing once the league is over, right under the league title', async () => {
    vi.mocked(api.fetchMyLeagueSummaries).mockResolvedValue([
      {
        groupId: 10,
        rank: 2,
        points: 50,
        participants: 6,
        pendingPredictions: 0,
        finished: true,
      },
    ]);
    renderHome({
      leagueKind: 'matchday',
      activeGroupPoolFormat: 'MATCH_DAY',
      isAuthenticated: true,
      userId: '2',
    });

    const closing = await screen.findByRole('region', { name: 'Ana gana Liga de amigos' });
    expect(within(closing).getByText('Has quedado 2.º de 6 con 50 pts')).toBeInTheDocument();
    const home = screen.getByRole('heading', { name: 'Liga de amigos' });
    expect(closing.compareDocumentPosition(home) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
});
