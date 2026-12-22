import { appState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import LeagueHomeDashboard from '../../components/Home/LeagueHomeDashboard';
import type { Match } from '../../types/api';

const navigate = vi.fn();

vi.mock(import('react-router-dom'), async (original) => ({
  ...(await original()),
  useNavigate: () => navigate,
}));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
const league = (over: object = {}) =>
  appState.mockImplementation(
    () =>
      ({
        activeGroupId: '10',
        activeGroupName: 'Tebas League',
        activeCompetitionName: 'LaLiga',
        activeGroupRules: null,
        leaderboardData: [],
        userGroups: [],
        userId: '7',
        isAuthenticated: false,
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        activeGroupWinnerOnly: false,
        loading: false,
        loadingLeaderboard: false,
        ...over,
      }) as never,
  );
league();
vi.mock('../../components/ActiveLeagueDropdown', () => ({ default: () => null }));
vi.mock('../../hooks/useMatchVoters', () => ({ useMatchVoters: () => new Map() }));
const mine = vi.hoisted(() => ({ prediction: undefined as object | undefined }));
vi.mock('../../hooks/useLeaguePredictions', () => ({
  useMyLeaguePrediction: () => mine.prediction,
  useMyPredictionLoad: () => ({ loading: false, failed: false, retry: vi.fn() }),
}));
const late = vi.hoisted(() => ({ closed: false }));
vi.mock('../../hooks/useCustomLock', () => ({ useLateEntryClosed: () => late.closed }));
vi.mock('../../services/api', async (original) => ({
  ...(await original<object>()),
  fetchMyLeagueSummaries: () => Promise.resolve([]),
}));
vi.mock('../../hooks/useRoundParticipants', () => ({ useRoundParticipants: () => [] }));

const match = (id: number, round: string, home: string, away: string): Match =>
  ({
    id,
    home,
    away,
    home_team_id: id * 10,
    away_team_id: id * 10 + 1,
    homeLogo: null,
    awayLogo: null,
    homeTeamLogo: null,
    awayTeamLogo: null,
    homeScore: null,
    awayScore: null,
    home_score: null,
    away_score: null,
    date: '2026-12-02T20:00:00Z',
    finished: false,
    round,
    groupName: null,
    winner: null,
    displayClock: null,
    isStartingSoon: false,
    status: 'SCHEDULED',
  }) as Match;

vi.mock('../../hooks/useLeagueHomeData', () => ({
  useLeagueHomeData: () => ({
    subtitle: 'Predicciones por jornada',
    loading: false,
    standings: null,
    matches: {
      title: 'Jornada 15',
      items: [
        match(840, 'Jornada 23', 'Barcelona', 'Atlético'),
        match(515, 'Jornada 8', 'Rayo', 'Athletic'),
        match(750, 'Jornada 15', 'Betis', 'Sevilla'),
      ],
      flipped: [],
      earlyRounds: new Map([[840, 'Jornada 23']]),
      lateRounds: new Map([[515, 'Jornada 8']]),
      to: '/jornadas',
      action: 'hacer tu predicción',
      allTo: '/jornadas',
      empty: '',
    },
  }),
}));

const renderDashboard = () =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <LeagueHomeDashboard />
      </QueryClientProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  navigate.mockClear();
  league();
});

it('un adelantado de otra jornada abre la suya, no la actual', () => {
  renderDashboard();

  fireEvent.click(screen.getByRole('button', { name: /Barcelona contra Atlético/ }));

  expect(navigate).toHaveBeenCalledWith('/jornadas', { state: { round: 'Jornada 23' } });
});

it('un aplazado de otra jornada también abre la suya', () => {
  renderDashboard();

  fireEvent.click(screen.getByRole('button', { name: /Rayo contra Athletic/ }));

  expect(navigate).toHaveBeenCalledWith('/jornadas', { state: { round: 'Jornada 8' } });
});

it('un partido de la jornada actual abre la actual', () => {
  renderDashboard();

  fireEvent.click(screen.getByRole('button', { name: /Betis contra Sevilla/ }));

  expect(navigate).toHaveBeenCalledWith('/jornadas', undefined);
});

it('una liga de cuadro sin rellenar lleva a la porra y nunca dice que está todo completado', async () => {
  const bracket = { leagueKind: 'customBracket', isAuthenticated: true };
  const me = [{ userId: 7, name: 'Ana', total: 0 }];
  league({ ...bracket, leaderboardData: me });
  const { unmount } = renderDashboard();

  fireEvent.click(await screen.findByRole('button', { name: 'Rellenar mi porra' }));
  expect(navigate).toHaveBeenCalledWith('/prediction');
  expect(screen.queryByText('Todo completado')).toBeNull();
  unmount();

  // Con un cruce ya cerrado no se puede entrar: tampoco se ofrece.
  late.closed = true;
  const { unmount: leave } = renderDashboard();
  expect(await screen.findByText('Tu puesto')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Rellenar mi porra' })).toBeNull();
  leave();
  late.closed = false;

  mine.prediction = { groupId: 10, data: {} };
  renderDashboard();
  expect(await screen.findByText('Tu puesto')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Rellenar mi porra' })).toBeNull();
  expect(screen.queryByText('Todo completado')).toBeNull();
  mine.prediction = undefined;
});
