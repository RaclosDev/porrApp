import { appState } from '../context/leagueDataMock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import LeagueHomeDashboard from '../../components/Home/LeagueHomeDashboard';
import { useAppStore } from '../../store/useAppStore';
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
const lock = vi.hoisted(() => ({ state: {} as object }));
const summaries = vi.hoisted(() => ({ list: [] as object[] }));
const mine = vi.hoisted(() => ({ list: [] as object[] }));
const fill = vi.hoisted(() => ({ needed: true }));
vi.mock('../../hooks/useBracketToFill', () => ({ useBracketToFill: () => fill.needed }));
vi.mock('../../services/api', async (original) => ({
  ...(await original<object>()),
  fetchMyLeagueSummaries: () => Promise.resolve(summaries.list),
  fetchCustomLockState: () => Promise.resolve(lock.state),
  fetchMyPredictions: () => Promise.resolve(mine.list),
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
      round: 'Jornada 15',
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
  summaries.list = [];
  navigate.mockClear();
  league();
});

it('un adelantado de otra jornada abre la suya, no la actual', () => {
  renderDashboard();

  fireEvent.click(screen.getByRole('button', { name: /Barcelona contra Atlético/ }));

  expect(navigate).toHaveBeenCalledWith('/jornadas', {
    state: { group: '10', round: 'Jornada 23', match: 840 },
  });
});

it('un aplazado de otra jornada también abre la suya', () => {
  renderDashboard();

  fireEvent.click(screen.getByRole('button', { name: /Rayo contra Athletic/ }));

  expect(navigate).toHaveBeenCalledWith('/jornadas', {
    state: { group: '10', round: 'Jornada 8', match: 515 },
  });
});

it('un partido de la jornada actual abre la actual en ese partido', () => {
  renderDashboard();

  fireEvent.click(screen.getByRole('button', { name: /Betis contra Sevilla/ }));

  expect(navigate).toHaveBeenCalledWith('/jornadas', {
    state: { group: '10', round: 'Jornada 15', match: 750 },
  });
});

it('por jornadas dice el próximo cierre, salvo que sea la hora de un partido a la vista', async () => {
  const summary = { groupId: 10, rank: 1, points: 0, participants: 1, pendingPredictions: 0 };
  league({ isAuthenticated: true, leaderboardData: [{ userId: 7, name: 'Ana', total: 0 }] });
  summaries.list = [{ ...summary, nextLockAt: '2026-12-02T19:00:00Z' }];
  const { unmount } = renderDashboard();
  expect(await screen.findByText(/^Próximo cierre mié 2 dic/)).toBeInTheDocument();
  unmount();

  summaries.list = [{ ...summary, nextLockAt: '2026-12-02T20:00:00Z' }];
  renderDashboard();
  expect(await screen.findByText('Tu puesto')).toBeInTheDocument();
  expect(screen.queryByText(/Próximo cierre/)).toBeNull();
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

  fill.needed = false;
  renderDashboard();
  expect(await screen.findByText('Tu puesto')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Rellenar mi porra' })).toBeNull();
  expect(screen.queryByText('Todo completado')).toBeNull();
});

it.each([
  ['con otra hora que los partidos lo dice', { nextLockAt: '2026-12-02T17:00:00Z' }, true],
  ['a la hora de un partido que ya se ve no lo repite', {}, false],
  [
    'sin porra y con algo ya cerrado no lo dice',
    { nextLockAt: '2026-12-02T17:00:00Z', anyLocked: true },
    false,
  ],
  [
    'con el cuadro a medias y un cruce cerrado no lo dice',
    { nextLockAt: '2026-12-02T17:00:00Z', anyLocked: true, lockedPicks: [[true, false], [false]] },
    false,
    [['Betis', null], [null]],
  ],
  [
    'con el cuadro entero y un cruce cerrado lo dice',
    { nextLockAt: '2026-12-02T17:00:00Z', anyLocked: true, lockedPicks: [[true, false], [false]] },
    true,
    [['Betis', 'Rayo'], ['Rayo']],
  ],
  ['en el Mundial también', { nextLockAt: '2026-12-02T17:00:00Z' }, true, undefined, 'groupStage'],
  ['y en los Worlds', { nextLockAt: '2026-12-02T17:00:00Z' }, true, undefined, 'ownBracket'],
  ['el Mundial, a la hora de un partido, no', {}, false, undefined, 'groupStage'],
  [
    'en la Copa, a medias y con cruces cerrados, dice el próximo',
    {
      nextLockAt: '2026-12-02T17:00:00Z',
      anyLocked: true,
      lockedPicks: [[true, false], [false]],
      knockoutRounds: [],
    },
    true,
    [['Betis', null], [null]],
    'knockoutDraw',
  ],
])('cuadro, cuándo cierra: %s', async (_, over, shown, customRounds?: unknown, kind?: string) => {
  mine.list = customRounds ? [{ groupId: 10, data: { customRounds } }] : [];
  useAppStore.setState({ activeGroupId: '10', isAuthenticated: true });
  lock.state = {
    lockedGroups: [],
    lockedPicks: [],
    anyLocked: false,
    nextLockAt: '2026-12-02T20:00:00Z',
    ...over,
  };
  league({
    leagueKind: kind ?? 'customBracket',
    isAuthenticated: true,
    leaderboardData: [{ userId: 7, name: 'Ana', total: 0 }],
  });
  renderDashboard();
  await screen.findByText('Tu puesto');
  if (shown) expect(await screen.findByText(/ierr[ae] mié 2 dic, /)).toBeInTheDocument();
  else {
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(/ierr[ae] /)).toBeNull();
  }
});

it.each([
  ['groupStage', '2026-12-02T17:00:00Z', true],
  ['groupStage', '2026-12-02T20:00:00Z', false],
  ['customBracket', '2026-12-02T17:00:00Z', false],
])('mientras llega el cierre vale el de la liga: %s, %s', async (kind, lockDate, shown) => {
  mine.list = [];
  useAppStore.setState({ activeGroupId: '10', isAuthenticated: true });
  lock.state = new Promise(() => {});
  league({
    leagueKind: kind,
    activeGroupLockDate: lockDate,
    isAuthenticated: true,
    leaderboardData: [{ userId: 7, name: 'Ana', total: 0 }],
  });
  renderDashboard();
  await screen.findByText('Tu puesto');
  expect(screen.queryAllByText(/^Cierra mié 2 dic, /)).toHaveLength(shown ? 1 : 0);
});

it.each([
  ['customBracket', 1],
  ['ownBracket', 0],
])('sin fechas, que cierra el resultado solo se dice en un torneo propio: %s', async (kind, n) => {
  mine.list = [];
  useAppStore.setState({ activeGroupId: '10', isAuthenticated: true });
  lock.state = {
    mode: 'PER_ROUND',
    lockedGroups: [],
    lockedPicks: [[false]],
    anyLocked: false,
    fullyLocked: false,
    nextLockAt: null,
  };
  league({
    leagueKind: kind,
    isAuthenticated: true,
    leaderboardData: [{ userId: 7, name: 'Ana', total: 0 }],
  });
  renderDashboard();
  await screen.findByText('Tu puesto');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryAllByText('Cada ronda se cierra con su primer resultado')).toHaveLength(n);
});
