import { appState, type AppState } from '../context/leagueDataMock';
import { appStateWith, group, matchdayFixture } from '../context/fixtures';
import type { MatchdaySubmissionResult } from '../../types/api';
import { configure, act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MatchdayPredictor from '../../pages/MatchdayPredictor';
import { hasLiveMatch } from '../../utils/matchday';
import * as api from '../../services/api';
import { menuOptions, optionLabels, chooseOption } from '../selectMenu';

// Los toques seguidos se envían juntos, hasta 3 s después.
configure({ asyncUtilTimeout: 5000 });

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', () => ({
  fetchMatchdayFixtures: vi.fn(),
  fetchLeaderboardMatchdays: vi.fn(),
  submitMatchdayPredictions: vi.fn(),
}));
vi.mock('../../components/Flag', () => ({ default: () => null }));
vi.mock('../../components/MatchFriendsPredictionsModal', () => ({ default: () => null }));

const fixture = (matchId: number, round: string, homeTeam: string) =>
  matchdayFixture({
    matchId,
    round,
    homeTeam,
    awayTeam: `Visitante ${matchId}`,
    matchDate: '2099-01-01T20:00:00',
    locked: false,
    finished: false,
    predHomeScore: null,
    predAwayScore: null,
    predSign: null,
  });

const signA = (sign: string) => `Predecir ${sign} en Equipo A - Visitante 101`;
const signB = (sign: string) => `Predecir ${sign} en Equipo B - Visitante 201`;

describe('matchday editing and navigation', () => {
  let context: AppState;
  let client: QueryClient;
  const tree = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MatchdayPredictor />
      </MemoryRouter>
    </QueryClientProvider>
  );
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    context = appStateWith({
      activeGroupId: '10',
      activeGroupName: 'Liga A',
      activeGroupPoolFormat: 'MATCH_DAY',
      leagueKind: 'matchday',
      isAuthenticated: true,
      userId: '7',
    });
    appState.mockImplementation(() => context);
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    // El servidor recuerda lo guardado y lo devuelve al volver a pedir los partidos.
    const saved = new Map<number, string | null>();
    vi.mocked(api.fetchMatchdayFixtures).mockImplementation((id) =>
      Promise.resolve(
        (id === '10'
          ? [fixture(101, 'Jornada 10', 'Equipo A')]
          : [fixture(201, 'Jornada 2', 'Equipo B')]
        ).map((f) => ({ ...f, predSign: saved.get(f.matchId) ?? null })),
      ),
    );
    vi.mocked(api.submitMatchdayPredictions).mockImplementation((_groupId, items) => {
      items.forEach((item) => saved.set(item.matchId, item.sign));
      return Promise.resolve({ success: true, saved: items.length, message: 'ok' });
    });
    // Sin resumen de jornadas se pide la temporada entera y las jornadas salen de los partidos.
    vi.mocked(api.fetchLeaderboardMatchdays).mockResolvedValue([]);
  });

  it('saves a pick right away and keeps it when switching leagues', async () => {
    const view = render(tree());
    fireEvent.click(await screen.findByRole('button', { name: signA('1') }));
    await waitFor(() =>
      expect(api.submitMatchdayPredictions).toHaveBeenCalledWith('10', [
        { matchId: 101, homeScore: null, awayScore: null, sign: '1' },
      ]),
    );
    await waitFor(() => expect(localStorage.getItem('draft_matchday_u7_g10')).toBeNull());
    context = { ...context, activeGroupId: '20', activeGroupName: 'Liga B' };
    view.rerender(tree());
    expect(await screen.findByRole('button', { name: signB('1') })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.queryByRole('button', { name: signA('1') })).not.toBeInTheDocument();
    context = { ...context, activeGroupId: '10' };
    view.rerender(tree());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: signA('1') })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
  });

  it('«Volver» de las predicciones de otra persona no la deja en el historial', async () => {
    const Where = () => <output>{JSON.stringify(useLocation().state)}</output>;
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter
          initialEntries={[
            {
              pathname: '/jornadas',
              state: { focus: { userId: 9, name: 'Dani' }, round: 'Jornada 10', otro: 1 },
            },
          ]}
        >
          <MatchdayPredictor />
          <Where />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Volver' }));

    expect(screen.queryByRole('button', { name: 'Volver' })).toBeNull();
    expect(document.querySelector('output')).toHaveTextContent(/^{"otro":1}$/);
  });

  it('lo que traía el enlace de otra liga no vale en esta', async () => {
    const at = (group: string) => (
      <QueryClientProvider client={client}>
        <MemoryRouter
          key={group}
          initialEntries={[
            { pathname: '/jornadas', state: { group, focus: { userId: 9, name: 'Dani' } } },
          ]}
        >
          <MatchdayPredictor />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const view = render(at('20'));
    await screen.findByRole('button', { name: signA('1') });
    expect(screen.queryByRole('button', { name: 'Volver' })).not.toBeInTheDocument();
    view.rerender(at('10'));
    expect(await screen.findByRole('button', { name: 'Volver' })).toBeInTheDocument();
  });

  it('only offers 1X2 picks, without score inputs', async () => {
    render(tree());
    expect(
      await screen.findByRole('group', { name: 'Predicción de Equipo A - Visitante 101' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  });

  it('keeps a pick being saved across a live refresh and only submits edited matches', async () => {
    let fail = () => {};
    vi.mocked(api.submitMatchdayPredictions).mockReturnValue(
      new Promise((_, reject) => (fail = () => reject(new Error('cortado')))),
    );
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: signA('2') }));
    await waitFor(() =>
      expect(api.submitMatchdayPredictions).toHaveBeenCalledWith('10', [
        { matchId: 101, homeScore: null, awayScore: null, sign: '2' },
      ]),
    );
    act(() =>
      client.setQueryData(
        ['matchdayFixtures', '10', '7', ''],
        [
          { ...fixture(101, 'Jornada 10', 'Equipo A'), displayClock: '0' },
          {
            ...fixture(102, 'Jornada 10', 'Otro'),
            predHomeScore: 0,
            predAwayScore: 0,
            predSign: 'X',
          },
        ],
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: signA('2') })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(1);
    // Un envío a medias es de todos los que miran ese borrador: se acaba antes de la siguiente prueba.
    await act(async () => fail());
  });

  it('sends a pick made while another one is saving as soon as it finishes', async () => {
    const finishers: ((result: MatchdaySubmissionResult) => void)[] = [];
    vi.mocked(api.submitMatchdayPredictions).mockImplementation(
      () => new Promise((resolve) => finishers.push(resolve)),
    );
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: signA('1') }));
    await waitFor(() => expect(finishers).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: signA('2') }));
    await act(async () => {});
    expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(1);
    await act(async () => finishers[0]({ success: true, saved: 1, message: 'ok' }));
    await waitFor(() => expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(2));
    expect(api.submitMatchdayPredictions).toHaveBeenLastCalledWith('10', [
      { matchId: 101, homeScore: null, awayScore: null, sign: '2' },
    ]);
    expect(JSON.parse(localStorage.getItem('draft_matchday_u7_g10') ?? '{}')['101'].sign).toBe('2');
    await act(async () => finishers[1]({ success: true, saved: 1, message: 'ok' }));
  }, 10_000);

  it('offers to retry when a save fails and keeps the pick', async () => {
    vi.mocked(api.submitMatchdayPredictions).mockRejectedValueOnce(new Error('Sin conexión'));
    render(tree());
    fireEvent.click(await screen.findByRole('button', { name: signA('X') }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión');
    expect(screen.getByRole('button', { name: signA('X') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(api.submitMatchdayPredictions).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('includes the final and provides calendar dates when the provider has no round', async () => {
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      fixture(101, 'final', 'Finalista'),
      fixture(102, 'group', 'Sin ronda'),
    ]);
    render(tree());
    const roundSelect = await screen.findByRole('button', { name: /^Seleccionar jornada: / });
    await waitFor(() => expect(optionLabels(roundSelect)).toContain('Final'));
    chooseOption(roundSelect, 'Fecha 2099-01-01');
    expect(screen.getByText('Sin ronda')).toBeInTheDocument();
    expect(screen.queryByText('Finalista')).not.toBeInTheDocument();
  });

  it('sends a pick left unsaved last time as soon as the round loads', async () => {
    localStorage.setItem(
      'draft_matchday_u7_g10',
      JSON.stringify({ 101: { homeScore: '', awayScore: '', sign: 'X' } }),
    );
    render(tree());
    await waitFor(() =>
      expect(api.submitMatchdayPredictions).toHaveBeenCalledWith('10', [
        { matchId: 101, homeScore: null, awayScore: null, sign: 'X' },
      ]),
    );
  });

  it('does not clear another league draft when a save finishes after switching', async () => {
    const finishers: ((result: MatchdaySubmissionResult) => void)[] = [];
    vi.mocked(api.submitMatchdayPredictions).mockImplementation(
      () => new Promise((resolve) => finishers.push(resolve)),
    );
    const view = render(tree());
    fireEvent.click(await screen.findByRole('button', { name: signA('1') }));
    await waitFor(() => expect(api.submitMatchdayPredictions).toHaveBeenCalled());
    context = { ...context, activeGroupId: '20' };
    view.rerender(tree());
    fireEvent.click(await screen.findByRole('button', { name: signB('X') }));
    await act(async () => finishers[0]({ success: true, saved: 1, message: 'ok' }));
    expect(screen.getByRole('button', { name: signB('X') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(JSON.parse(localStorage.getItem('draft_matchday_u7_g20') ?? '{}')['201'].sign).toBe('X');
  });

  it('shows the save status and hides it again after 3 s', async () => {
    render(tree());
    const pick = await screen.findByRole('button', { name: signA('1') });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.click(pick);
      expect(await screen.findByText(/Guardado/)).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(3000));
      expect(screen.queryByText(/Guardado/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('only polls fixtures while a match is in play', () => {
    const now = Date.parse('2030-05-01T20:30:00Z');
    const base = fixture(1, 'Jornada 1', 'A');
    expect(hasLiveMatch([{ ...base, matchDate: '2030-05-02T20:00:00Z' }], now)).toBe(false);
    expect(hasLiveMatch([{ ...base, matchDate: '2030-05-01T20:00:00Z' }], now)).toBe(true);
    expect(
      hasLiveMatch([{ ...base, matchDate: '2030-05-01T20:00:00Z', finished: true }], now),
    ).toBe(false);
    expect(hasLiveMatch(undefined, now)).toBe(false);
  });

  it('lists every round in one selector and navigates with previous/next controls', async () => {
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      { ...fixture(1, 'Jornada 1', 'Equipo 1'), finished: true },
      { ...fixture(2, 'Jornada 2', 'Equipo 2'), finished: true },
      { ...fixture(3, 'Jornada 3', 'Equipo 3'), finished: true },
      { ...fixture(4, 'Jornada 4', 'Equipo 4'), finished: false },
      { ...fixture(5, 'Jornada 5', 'Equipo 5'), finished: false },
      { ...fixture(6, 'Jornada 6', 'Equipo 6'), finished: false },
    ]);
    render(tree());

    // "Todas las Jornadas" button must not exist
    expect(screen.queryByRole('button', { name: 'Todas las Jornadas' })).not.toBeInTheDocument();

    const roundSelect = await screen.findByRole('button', { name: /^Seleccionar jornada: / });
    // The current round (first with pending matches) is selected by default
    expect(roundSelect).toHaveAttribute('data-value', 'Jornada 4');
    expect(menuOptions(roundSelect).map((o) => o.dataset.value)).toEqual([
      'Jornada 1',
      'Jornada 2',
      'Jornada 3',
      'Jornada 4',
      'Jornada 5',
      'Jornada 6',
    ]);
    expect(screen.queryByLabelText('Jornadas anteriores')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Jornada siguiente' }));
    expect(roundSelect).toHaveAttribute('data-value', 'Jornada 5');

    chooseOption(roundSelect, 'Jornada 1');
    expect(roundSelect).toHaveAttribute('data-value', 'Jornada 1');
    expect(screen.getByRole('button', { name: 'Jornada anterior' })).toBeDisabled();

    // Counter scopes to the selected round (J1 has 1 match, 0 predicted -> 0/1, not 0/6)
    expect(screen.getByText('Por completar: 1 de 1')).toBeInTheDocument();
    // A fully played round shows its finished matches instead of an empty "Por jugar" tab
    expect(screen.getByRole('tab', { name: /Finalizados/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('Equipo 1')).toBeInTheDocument();
  });

  it('hides finished matches from "Por jugar" and lists unpredicted ones in "Por completar"', async () => {
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([
      { ...fixture(1, 'Jornada 1', 'Jugado'), finished: true, locked: true },
      { ...fixture(2, 'Jornada 1', 'Pronosticado'), predSign: '1' },
      fixture(3, 'Jornada 1', 'Sin pronóstico'),
    ]);
    render(tree());
    expect(await screen.findByRole('tab', { name: 'Por jugar 2' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByText('Jugado')).not.toBeInTheDocument();
    expect(screen.getByText('Pronosticado')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Por completar 1' }));
    expect(screen.getByText('Sin pronóstico')).toBeInTheDocument();
    expect(screen.queryByText('Pronosticado')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Finalizados 1' }));
    expect(screen.getByText('Jugado')).toBeInTheDocument();
  });

  it('en una jornada terminada cada pestaña cuenta los partidos que lista', async () => {
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue(
      Array.from({ length: 9 }, (_, index) => ({
        ...fixture(index + 1, 'Jornada 1', `Local ${index + 1}`),
        finished: true,
        locked: true,
      })),
    );
    render(tree());

    // La pestaña abierta es la de los nueve terminados, no una vacía con un 0.
    expect(await screen.findByRole('tab', { name: 'Finalizados 9' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getAllByText(/^Local \d$/)).toHaveLength(9);
    expect(screen.queryByRole('tab', { name: /Todos/ })).not.toBeInTheDocument();

    // Las otras dos dicen 0 y, al abrirlas, no listan ninguno.
    const empties = [
      ['Por jugar 0', 'No queda nada por jugar.'],
      ['Por completar 0', 'No queda nada por completar.'],
    ];
    for (const [tab, message] of empties) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      expect(screen.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
      expect(screen.queryByText(/^Local \d$/)).not.toBeInTheDocument();
      expect(screen.getByText(message)).toBeInTheDocument();
    }
  });
});

describe('opening a league from a reminder link', () => {
  it('waits for the leagues to load and switches instead of leaving through the active league', () => {
    const champions = group({ id: 20, name: 'Champions', poolFormat: 'MATCH_DAY' });
    // Como el store real, cambiar de liga la activa al momento.
    const changeGroup = vi.fn(() => {
      current = {
        ...current,
        activeGroupId: '20',
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
      };
    });
    // Liga activa sin jornadas (p. ej. un cuadro de LoL) y las ligas del usuario aún cargando.
    let current: AppState = appStateWith({
      activeGroupId: '5',
      activeGroupPoolFormat: 'FULL_BRACKET',
      leagueKind: 'ownBracket',
      isAuthenticated: true,
      userId: '7',
      userGroups: [],
      userGroupsLoaded: false,
      changeGroup,
    });
    appState.mockImplementation(() => current);
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([]);
    vi.mocked(api.fetchLeaderboardMatchdays).mockResolvedValue([]);
    const client = new QueryClient();
    const tree = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/jornadas?group=20']}>
          <Routes>
            <Route path="/jornadas" element={<MatchdayPredictor />} />
            <Route path="/" element={<p>Inicio</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const view = render(tree());
    expect(screen.queryByText('Inicio')).not.toBeInTheDocument();
    expect(changeGroup).not.toHaveBeenCalled();

    current = { ...current, userGroups: [champions], userGroupsLoaded: true };
    view.rerender(tree());
    expect(changeGroup).toHaveBeenCalledWith(20);
    expect(screen.queryByText('Inicio')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Jornadas|Champions/ })).toBeInTheDocument();
  });
});

describe('opening a league without matchdays from a notification link', () => {
  it('switches to it and lands on its own prediction', () => {
    const bracket = group({ id: 30, name: 'Cuadro', poolFormat: 'FULL_BRACKET' });
    let current: AppState = appStateWith({
      activeGroupId: '5',
      activeGroupPoolFormat: 'MATCH_DAY',
      leagueKind: 'matchday',
      isAuthenticated: true,
      userId: '7',
      userGroups: [bracket],
      userGroupsLoaded: true,
    });
    const changeGroup = vi.fn(() => {
      current = {
        ...current,
        activeGroupId: '30',
        activeGroupPoolFormat: 'FULL_BRACKET',
        leagueKind: 'ownBracket',
      };
    });
    current = { ...current, changeGroup };
    appState.mockImplementation(() => current);
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([]);
    vi.mocked(api.fetchLeaderboardMatchdays).mockResolvedValue([]);
    const client = new QueryClient();
    const tree = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/jornadas?group=30']}>
          <Routes>
            <Route path="/jornadas" element={<MatchdayPredictor />} />
            <Route path="/prediction" element={<p>Mi porra</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const view = render(tree());
    expect(changeGroup).toHaveBeenCalledWith(30);
    view.rerender(tree());
    expect(screen.getByText('Mi porra')).toBeInTheDocument();
  });
});

describe('matchday screen with the league round summary', () => {
  let client: QueryClient;
  const matchday = (label: string, current = false) => ({
    label,
    date: null,
    finished: !current,
    current,
    matchCount: 1,
    pointsByPrediction: {},
  });
  const tree = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MatchdayPredictor />
      </MemoryRouter>
    </QueryClientProvider>
  );

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    appState.mockImplementation(() =>
      appStateWith({
        activeGroupId: '10',
        activeGroupName: 'Liga A',
        activeGroupPoolFormat: 'MATCH_DAY',
        leagueKind: 'matchday',
        isAuthenticated: true,
        userId: '7',
      }),
    );
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    vi.mocked(api.fetchLeaderboardMatchdays).mockResolvedValue([
      matchday('Jornada 1'),
      matchday('Jornada 2', true),
      matchday('Jornada 3'),
    ]);
    vi.mocked(api.fetchMatchdayFixtures).mockImplementation((_groupId, round = '') =>
      Promise.resolve([fixture(Number(round.slice(-1)), round, `Local ${round}`)]),
    );
  });

  it('only requests the selected round and lists the rounds from the summary', async () => {
    render(tree());
    const roundSelect = await screen.findByRole('button', { name: /^Seleccionar jornada: / });
    expect(roundSelect).toHaveAttribute('data-value', 'Jornada 2');
    expect(menuOptions(roundSelect).map((o) => o.dataset.value)).toEqual([
      'Jornada 1',
      'Jornada 2',
      'Jornada 3',
    ]);
    expect(await screen.findByText('Local Jornada 2')).toBeInTheDocument();
    expect(api.fetchMatchdayFixtures).toHaveBeenCalledTimes(1);
    expect(api.fetchMatchdayFixtures).toHaveBeenCalledWith('10', 'Jornada 2');

    fireEvent.click(screen.getByRole('button', { name: 'Jornada siguiente' }));
    expect(await screen.findByText('Local Jornada 3')).toBeInTheDocument();
    expect(api.fetchMatchdayFixtures).toHaveBeenLastCalledWith('10', 'Jornada 3');
    expect(api.fetchMatchdayFixtures).not.toHaveBeenCalledWith('10', '');
  });

  it('al completar la jornada tras cambiar de jornada, la lista no se duplica', async () => {
    const view = render(tree());
    await screen.findByText('Local Jornada 2');
    fireEvent.click(screen.getByRole('button', { name: 'Jornada siguiente' }));
    for (const sign of ['1', 'X', '2']) {
      const pick = { name: `Predecir ${sign} en Local Jornada 3 - Visitante 3` };
      fireEvent.click(await screen.findByRole('button', pick));
      await waitFor(() => expect(localStorage.getItem('draft_matchday_u7_g10')).toBeNull());
      expect(screen.getByRole('button', pick)).toHaveAttribute('aria-pressed', 'true');
    }
    expect(view.getAllByText('Local Jornada 3')).toHaveLength(1);
    // Tres guardados, uno cada 3 s como mucho.
  }, 20_000);

  it('falls back to the whole season when the summary cannot be loaded', async () => {
    vi.mocked(api.fetchLeaderboardMatchdays).mockRejectedValue(new Error('caído'));
    vi.mocked(api.fetchMatchdayFixtures).mockResolvedValue([fixture(1, 'Jornada 1', 'Equipo 1')]);
    render(tree());
    expect(await screen.findByText('Equipo 1')).toBeInTheDocument();
    expect(api.fetchMatchdayFixtures).toHaveBeenCalledWith('10', '');
  });

  it('keeps the draft of another round while browsing rounds', async () => {
    // Sin conexión: el guardado no termina y el borrador se conserva.
    vi.mocked(api.submitMatchdayPredictions).mockReturnValue(new Promise(() => {}));
    render(tree());
    const pickJ2 = 'Predecir X en Local Jornada 2 - Visitante 2';
    fireEvent.click(await screen.findByRole('button', { name: pickJ2 }));
    fireEvent.click(screen.getByRole('button', { name: 'Jornada siguiente' }));
    await screen.findByText('Local Jornada 3');
    expect(JSON.parse(localStorage.getItem('draft_matchday_u7_g10') ?? '{}')['2'].sign).toBe('X');

    fireEvent.click(screen.getByRole('button', { name: 'Jornada anterior' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: pickJ2 })).toHaveAttribute('aria-pressed', 'true'),
    );
  });
});
