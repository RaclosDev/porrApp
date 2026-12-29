import { appState } from '../context/leagueDataMock';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import KnockoutDrawPredictor from '../../pages/KnockoutDrawPredictor';
import KnockoutDrawResults from '../../pages/KnockoutDrawResults';
import toast from 'react-hot-toast';
import * as api from '../../services/api';
import { ApiError } from '../../services/apiError';
import { queryClient } from '../../services/queryClient';
import { trackDraft } from '../../services/pendingDrafts';
import { useAppStore } from '../../store/useAppStore';
import { draftKey } from '../../utils/drafts';
import * as leaguePredictions from '../../hooks/useLeaguePredictions';
import { appStateWith } from '../context/fixtures';
import type { Match } from '../../types/api';

vi.mock('../../services/api');
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../hooks/useLeaguePredictions', () => ({
  useMyLeaguePrediction: vi.fn(),
  useMyPredictionLoad: vi.fn(() => ({ loading: false, failed: false, retry: vi.fn() })),
}));

const leg = (id: number, home: string, away: string, date: string, fields: Partial<Match> = {}) =>
  ({
    id,
    home,
    away,
    date,
    round: 'playoff',
    finished: false,
    status: 'SCHEDULED',
    homeScore: null,
    awayScore: null,
    ...fields,
  }) as unknown as Match;

const lockState = (lockedPicks: boolean[][] = [[false, false], []]) => ({
  mode: 'PER_ROUND' as const,
  offsetMinutes: 0,
  lockDate: null,
  lockedGroups: [],
  lockedPicks,
  anyLocked: lockedPicks.flat().some(Boolean),
  fullyLocked: false,
  nextLockAt: '2027-02-16T21:00:00+01:00',
  knockoutRounds: [
    {
      round: 'playoff',
      drawn: true,
      expectedTies: 2,
      ties: [
        { home: 'Galatasaray', away: 'Juventus', winner: null, matchIds: [1, 2] },
        { home: 'Benfica', away: 'Real Madrid', winner: null, matchIds: [3, 4] },
      ],
    },
    { round: 'r16', drawn: false, expectedTies: 8, ties: [] },
  ],
});

const renderPredictor = (page = <KnockoutDrawPredictor />) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {page}
    </QueryClientProvider>,
  );

describe('KnockoutDrawPredictor', () => {
  afterEach(() => onlineManager.setOnline(true));
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue(undefined);
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '10',
        activeGroupName: 'Champions 2027',
        leagueKind: 'knockoutDraw',
        activeGroupIsLocked: false,
        userName: 'Tester',
        allGames: [
          leg(1, 'Galatasaray', 'Juventus', '2027-02-16T21:00:00+01:00'),
          leg(2, 'Juventus', 'Galatasaray', '2027-02-24T21:00:00+01:00'),
          leg(3, 'Benfica', 'Real Madrid', '2027-02-17T21:00:00+01:00'),
          leg(4, 'Real Madrid', 'Benfica', '2027-02-25T21:00:00+01:00'),
        ],
      }),
    );
    vi.mocked(api.createPrediction).mockResolvedValue(undefined as never);
  });

  it('guarda sola quién pasa en cada cruce de la ronda sorteada', async () => {
    vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState());
    renderPredictor();

    expect(await screen.findByRole('tab', { name: /^Playoff/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText(/Ida .*16 feb/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pasar a Real Madrid' }));

    await waitFor(() =>
      expect(api.createPrediction).toHaveBeenCalledWith(
        expect.objectContaining({ customRounds: [[null, 'Real Madrid']], champion: null }),
        '10',
      ),
    );
    expect(await screen.findByText('Guardado')).toBeInTheDocument();
  });

  it('no deja cambiar un cruce cerrado ni elegir en una ronda sin sortear', async () => {
    vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState([[true, true], []]));
    renderPredictor();

    expect(await screen.findByText('Cerrada.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pasar a/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Octavos' }));
    expect(screen.getByText('Por sortear.')).toBeInTheDocument();
  });

  it('sin red queda «Sin enviar», sobrevive a cerrar la pantalla y se envía al volver a abrirla con conexión', async () => {
    localStorage.clear();
    vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState());
    const first = renderPredictor();
    await screen.findByRole('tab', { name: /^Playoff/ });
    act(() => onlineManager.setOnline(false));
    fireEvent.click(screen.getByRole('button', { name: 'Pasar a Real Madrid' }));
    expect(await screen.findByText('Sin enviar')).toBeInTheDocument();
    first.unmount();

    expect(api.createPrediction).not.toHaveBeenCalled();

    act(() => onlineManager.setOnline(true));
    renderPredictor();
    expect(await screen.findByText('Guardado')).toBeInTheDocument();
    expect(api.createPrediction).toHaveBeenCalledTimes(1);
    expect(api.createPrediction).toHaveBeenCalledWith(
      expect.objectContaining({ customRounds: [[null, 'Real Madrid']] }),
      '10',
    );
    expect(Object.keys(localStorage).filter((key) => key.startsWith('draft_'))).toEqual([]);
  });

  describe('con un cruce que acaba de empezar', () => {
    let closed: boolean;
    const renderShared = () =>
      render(
        <QueryClientProvider client={queryClient}>
          <KnockoutDrawPredictor />
        </QueryClientProvider>,
      );
    beforeEach(() => {
      localStorage.clear();
      queryClient.clear();
      closed = false;
      vi.mocked(api.fetchCustomLockState).mockImplementation(async () =>
        lockState([[closed, false], []]),
      );
      vi.mocked(api.createPrediction).mockImplementation(async (data) => {
        if (closed && data.customRounds?.[0]?.[0])
          throw new ApiError(409, 'Ese cruce ya ha empezado y no se puede cambiar');
        return undefined as never;
      });
    });

    it('lo quita, lo dice y guarda los demás cambios', async () => {
      renderShared();
      await screen.findByRole('tab', { name: /^Playoff/ });
      closed = true;
      fireEvent.click(screen.getByRole('button', { name: 'Pasar a Juventus' }));
      fireEvent.click(screen.getByRole('button', { name: 'Pasar a Real Madrid' }));

      expect(await screen.findByText('Guardado', {}, { timeout: 4000 })).toBeInTheDocument();
      expect(api.createPrediction).toHaveBeenCalledTimes(2);
      expect(api.createPrediction).toHaveBeenLastCalledWith(
        expect.objectContaining({ customRounds: [[null, 'Real Madrid']] }),
        '10',
      );
      expect(toast).toHaveBeenCalledTimes(1);
      expect(toast).toHaveBeenCalledWith('Ya ha empezado: ese cambio no se guardó.', {
        id: 'closed-part',
      });

      // Y se sigue pudiendo elegir en lo que está abierto.
      fireEvent.click(screen.getByRole('button', { name: 'Pasar a Benfica' }));
      await waitFor(() =>
        expect(api.createPrediction).toHaveBeenLastCalledWith(
          expect.objectContaining({ customRounds: [[null, 'Benfica']] }),
          '10',
        ),
      );
    });

    it('si se cierra todo, vuelve a lo guardado y lo dice', async () => {
      renderShared();
      await screen.findByRole('tab', { name: /^Playoff/ });
      vi.mocked(api.createPrediction).mockRejectedValue(new ApiError(409, 'Cerrada'));
      vi.mocked(api.fetchCustomLockState).mockResolvedValue({
        ...lockState([[true, true], []]),
        fullyLocked: true,
      });
      fireEvent.click(screen.getByRole('button', { name: 'Pasar a Juventus' }));

      expect(
        await screen.findByText('Predicción cerrada', {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
      expect(Object.keys(localStorage).filter((key) => key.startsWith('draft_'))).toEqual([]);
      expect(api.createPrediction).toHaveBeenCalledTimes(1);
    });
  });

  describe('playoffs de la NBA', () => {
    const nbaState = {
      ...lockState([[false, false]]),
      mode: 'PER_MATCH' as const,
      knockoutRounds: [
        {
          round: 'r16',
          drawn: true,
          expectedTies: 8,
          bestOf: 7,
          ties: [
            { home: 'Cavaliers', away: 'Heat', winner: null, matchIds: [11, 12], conference: 'E' },
            {
              home: 'Thunder',
              away: 'Grizzlies',
              winner: null,
              matchIds: [21, 22],
              conference: 'W',
            },
          ],
        },
        { round: 'qf', drawn: false, expectedTies: 4, bestOf: 7, ties: [] },
      ],
    };

    beforeEach(() => {
      appState.mockReturnValue(
        appStateWith({
          activeGroupId: '20',
          activeGroupName: 'Playoffs 2027',
          leagueKind: 'knockoutDraw',
          activeGroupIsLocked: false,
          activeCompetitionExternalId: 'nba',
          userName: 'Tester',
          allGames: [
            leg(11, 'Cavaliers', 'Heat', '2027-04-19T00:30:00+02:00', { round: 'r16' }),
            leg(12, 'Cavaliers', 'Heat', '2027-04-21T01:00:00+02:00', { round: 'r16' }),
            leg(21, 'Thunder', 'Grizzlies', '2027-04-20T21:30:00+02:00', { round: 'r16' }),
            leg(22, 'Thunder', 'Grizzlies', '2027-04-23T03:30:00+02:00', { round: 'r16' }),
          ],
        }),
      );
    });

    it('elige quién gana la serie y en cuántos partidos, agrupadas por conferencia', async () => {
      vi.mocked(api.fetchCustomLockState).mockResolvedValue(nbaState);
      renderPredictor();

      expect(await screen.findByRole('tab', { name: /^1\.ª ronda/ })).toBeInTheDocument();
      expect(screen.getByText('Conferencia Este')).toBeInTheDocument();
      expect(screen.getByText('Conferencia Oeste')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Pasar a Thunder' }));
      fireEvent.click(
        await screen.findByRole('button', { name: 'Thunder gana 4-1, en 5 partidos' }),
      );

      await waitFor(() =>
        expect(api.createPrediction).toHaveBeenCalledWith(
          expect.objectContaining({
            customRounds: [[null, 'Thunder']],
            customSeriesGames: [[null, 5]],
          }),
          '20',
        ),
      );
    });

    it('sin series aún, dice cuándo empiezan los playoffs', async () => {
      vi.mocked(api.fetchCustomLockState).mockResolvedValue({
        ...nbaState,
        knockoutRounds: [],
        playoffsStart: '2027-04-12T09:00:00+02:00',
      });
      renderPredictor();

      expect(
        await screen.findByText(/Los playoffs empiezan el lunes, 12 de abril/),
      ).toBeInTheDocument();
    });
  });

  it('avisa si aún no hay cruces', async () => {
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({ ...lockState(), knockoutRounds: [] });
    renderPredictor();

    expect(await screen.findByText(/Aún no se han sorteado los cruces/)).toBeInTheDocument();
  });

  it('antes del sorteo de la Champions dice cuándo se sortea, y la tabla de la fase de liga solo sale en Resultados', async () => {
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '10',
        activeCompetitionId: 3,
        activeCompetitionName: 'UEFA Champions League',
        activeCompetitionExternalId: 'uefa.champions',
        leagueKind: 'knockoutDraw',
        allGames: [],
      }),
    );
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({ ...lockState(), knockoutRounds: [] });
    vi.mocked(api.fetchCompetitionStandings).mockResolvedValue([
      {
        rank: 1,
        teamName: 'Paris Saint-Germain',
        teamLogo: null,
        points: 12,
        gamesPlayed: 4,
        wins: 4,
        ties: 0,
        losses: 0,
        goalDiff: 9,
        goalsFor: 11,
        goalsAgainst: 2,
      },
    ] as never);
    const { unmount } = renderPredictor();
    expect(await screen.findByText(/se sortean al acabar la fase de liga/)).toBeInTheDocument();
    expect(api.fetchCompetitionStandings).not.toHaveBeenCalled();
    unmount();

    renderPredictor(<KnockoutDrawResults />);
    expect(await screen.findByText(/se sortean al acabar la fase de liga/)).toBeInTheDocument();
    expect(await screen.findByText('Paris Saint-Germain')).toBeInTheDocument();
  });

  it('en la Copa del Rey avisa de que se predice desde dieciseisavos', async () => {
    appState.mockReturnValue(
      appStateWith({
        activeGroupId: '10',
        activeCompetitionExternalId: 'esp.copa_del_rey',
        leagueKind: 'knockoutDraw',
        allGames: [],
      }),
    );
    vi.mocked(api.fetchCustomLockState).mockResolvedValue({ ...lockState(), knockoutRounds: [] });
    renderPredictor();

    expect(await screen.findByText(/Se predice desde dieciseisavos/)).toBeInTheDocument();
  });

  it('enseña lo guardado al volver la red aunque la predicción sea la misma', async () => {
    const prediction = (team: string) =>
      ({ key: '7', data: { customRounds: [[null, team]], champion: null } }) as never;
    vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState());
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue(prediction('Benfica'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = () => (
      <QueryClientProvider client={client}>
        <KnockoutDrawPredictor />
      </QueryClientProvider>
    );
    const { rerender } = render(page());
    const pressed = (name: string) => screen.getByRole('button', { name: new RegExp(name) });
    await screen.findByRole('tab', { name: /^Playoff/ });
    expect(pressed('Benfica')).toHaveAttribute('aria-pressed', 'true');

    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue(prediction('Real Madrid'));
    rerender(page());
    await waitFor(() => expect(pressed('Real Madrid')).toHaveAttribute('aria-pressed', 'true'));
    expect(pressed('Benfica')).toHaveAttribute('aria-pressed', 'false');
  });

  it('al guardar enseña el cruce que otro dispositivo cambió mientras tanto', async () => {
    localStorage.clear();
    const prediction = (picks: (string | null)[]) =>
      ({ key: '7', data: { customRounds: [picks], champion: null } }) as never;
    vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState());
    vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue(
      prediction(['Juventus', null]),
    );
    // El otro dispositivo puso al Galatasaray y el servidor mezcla cruce a cruce.
    vi.mocked(api.createPrediction).mockImplementation(async () => {
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue(
        prediction(['Galatasaray', 'Benfica']),
      );
      return undefined as never;
    });
    renderPredictor();
    const pressed = (name: string) => screen.getByRole('button', { name: new RegExp(name) });
    await screen.findByRole('tab', { name: /^Playoff/ });
    fireEvent.click(pressed('Benfica'));

    await waitFor(() => expect(pressed('Galatasaray')).toHaveAttribute('aria-pressed', 'true'));
    expect(pressed('Benfica')).toHaveAttribute('aria-pressed', 'true');
    expect(api.createPrediction).toHaveBeenCalledTimes(1);
  });

  describe('con un envío en camino', () => {
    const KEY = draftKey('knockout', '10', 'Tester');
    /** Un envío que no acaba hasta que se diga. */
    const flight = () => {
      let done = () => {};
      void trackDraft(KEY, new Promise<void>((resolve) => (done = resolve)));
      return () => act(async () => done());
    };
    const bothRounds = (): ReturnType<typeof lockState> => {
      const state = lockState([
        [false, false],
        [false, false],
      ]);
      const [first] = state.knockoutRounds;
      state.knockoutRounds = [first, { ...first, round: 'r16' }];
      return state;
    };
    const tab = (name: RegExp) => screen.getByRole('tab', { name });
    const button = (name: RegExp) => screen.getByRole('button', { name });

    beforeEach(() => {
      localStorage.clear();
      queryClient.clear();
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        key: '7',
        data: { customRounds: [['Juventus', 'Benfica']], champion: null },
      } as never);
    });

    it('al volver a la pantalla no deja tocar hasta tener lo guardado, y no borra los demás cruces', async () => {
      vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState());
      const land = flight();
      renderPredictor();

      expect(await screen.findByText('Cargando tu predicción…')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Real Madrid/ })).not.toBeInTheDocument();

      await land();
      fireEvent.click(await screen.findByRole('button', { name: 'Pasar a Real Madrid' }));
      await waitFor(() => expect(api.createPrediction).toHaveBeenCalled());
      expect(vi.mocked(api.createPrediction).mock.lastCall?.[0]).toMatchObject({
        customRounds: [['Juventus', 'Real Madrid']],
        knownRounds: [['Juventus', 'Benfica']],
        removalsMeant: true,
      });
    });

    it('al volver la red sigue lo elegido en la misma ronda, y lo que se toque entre tanto se ve ya y se envía después con lo demás', async () => {
      vi.mocked(api.fetchCustomLockState).mockResolvedValue(bothRounds());
      vi.mocked(leaguePredictions.useMyLeaguePrediction).mockReturnValue({
        key: '7',
        data: { customRounds: [['Juventus']], champion: null },
      } as never);
      renderPredictor();
      await screen.findByRole('tab', { name: /^Playoff/ });

      act(() => onlineManager.setOnline(false));
      fireEvent.click(button(/Benfica/));
      expect(await screen.findByText('Sin enviar')).toBeInTheDocument();
      const land = flight();
      act(() => onlineManager.setOnline(true));

      expect(await screen.findByText('Guardando…')).toBeInTheDocument();
      expect(tab(/^Playoff/)).toHaveAttribute('aria-selected', 'true');
      expect(button(/Juventus/)).toHaveAttribute('aria-pressed', 'true');
      expect(button(/Benfica/)).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(button(/Real Madrid/));
      expect(button(/Real Madrid/)).toHaveAttribute('aria-pressed', 'true');
      expect(api.createPrediction).not.toHaveBeenCalled();

      await land();
      await waitFor(
        () =>
          expect(vi.mocked(api.createPrediction).mock.lastCall?.[0].customRounds).toEqual([
            ['Juventus', 'Real Madrid'],
          ]),
        { timeout: 3000 },
      );
      // Nunca solo: el otro cruce va siempre.
      vi.mocked(api.createPrediction).mock.calls.forEach(([data]) =>
        expect(data.customRounds?.[0]?.[0]).toBe('Juventus'),
      );
      expect(tab(/^Playoff/)).toHaveAttribute('aria-selected', 'true');
    });

    it('si la red vuelve y se va mientras se mira lo guardado, se sigue eligiendo y no se borra nada', async () => {
      useAppStore.setState({ userId: 'Tester', isAuthenticated: true });
      vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState());
      let answer = () => {};
      vi.mocked(api.fetchMyPredictions).mockReturnValue(
        new Promise((resolve) => (answer = () => resolve([]))),
      );
      renderPredictor();
      await screen.findByRole('tab', { name: /^Playoff/ });
      act(() => onlineManager.setOnline(false));
      fireEvent.click(button(/Galatasaray/));
      act(() => onlineManager.setOnline(true));
      expect(await screen.findByText('Guardando…')).toBeInTheDocument();
      act(() => onlineManager.setOnline(false));

      expect(await screen.findByText('Sin enviar')).toBeInTheDocument();
      fireEvent.click(button(/Real Madrid/));
      expect(button(/Real Madrid/)).toHaveAttribute('aria-pressed', 'true');

      const both = [['Galatasaray', 'Real Madrid']];
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([
        { key: '7', groupId: 10, data: { customRounds: [['Juventus', 'Benfica']] } },
      ] as never);
      await act(async () => answer());
      act(() => onlineManager.setOnline(true));
      await waitFor(() => expect(api.createPrediction).toHaveBeenCalled(), { timeout: 3000 });
      vi.mocked(api.createPrediction).mock.calls.forEach(([data]) =>
        expect(data.customRounds).toEqual(both),
      );
      useAppStore.setState({ userId: '', isAuthenticated: false });
    });

    it('quitarlo todo a propósito sigue enviándose', async () => {
      vi.mocked(api.fetchCustomLockState).mockResolvedValue(lockState());
      renderPredictor();
      fireEvent.click(await screen.findByRole('button', { name: /Juventus/ }));
      fireEvent.click(button(/Benfica/));
      await waitFor(() =>
        expect(api.createPrediction).toHaveBeenCalledWith(
          expect.objectContaining({ customRounds: [], removalsMeant: true }),
          '10',
        ),
      );
    });
  });
});
