import { appState, type AppState } from '../context/leagueDataMock';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLeaderboard } from '../../hooks/useLeaderboard';
import { drawRanking } from '../../components/leaderboard/rankingImage';

vi.mock('../../components/leaderboard/rankingImage', () => ({ drawRanking: vi.fn() }));

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));

const originalCreateObjectURL = URL.createObjectURL;

// El hook solo lee una parte del contexto; los mocks rellenan esa parte.
const mockAppContext = (value: Record<string, unknown>) =>
  appState.mockReturnValue(value as unknown as AppState);

describe('useLeaderboard hook', () => {
  const mockLeaderboardData = [
    {
      id: 1,
      userId: 10,
      name: 'Carlos',
      predictionName: 'Porra Carlos',
      total: 100,
      matchPoints: 40,
      pending: false,
    },
    {
      id: 2,
      userId: 20,
      name: 'Elena',
      predictionName: 'Porra Elena',
      total: 120,
      matchPoints: 50,
      pending: false,
    },
    {
      id: 3,
      userId: 30,
      name: 'Moroso',
      predictionName: 'Porra Moroso',
      total: 150,
      matchPoints: 60,
      pending: true, // No pagado
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockAppContext({
      leaderboardData: mockLeaderboardData,
      loading: false,
      activeGroupName: 'Liga Amigos',
      activeGroupId: 10,
      activeGroupPichichi: true,
      activeGroupPoolFormat: 'FULL_BRACKET',
      activeGroupAdminIds: [20, 10],
      userId: 10,
      userName: 'Carlos',
    });
  });

  it('al volver atrás conserva la jornada elegida, y en otra liga o tras pasar a la general, no', () => {
    const day = (label: string, current: boolean) => ({
      label,
      current,
      finished: !current,
      pointsByPrediction: { 1: 1 },
    });
    const state = {
      ...appState(),
      leaderboardMatchdays: [day('Jornada 1', false), day('Jornada 2', true)],
    };
    mockAppContext(state);
    const open = () => renderHook(() => useLeaderboard());
    const first = open();
    act(() => first.result.current.handleSelectMatchday('Jornada 1'));
    first.unmount();

    const back = open();
    expect(back.result.current.selectedMatchday).toBe('Jornada 1');
    expect(back.result.current.sortColumn).toBe('matchday');
    back.unmount();
    mockAppContext({ ...state, activeGroupId: 11 });
    expect(open().result.current.selectedMatchday).toBe('Jornada 2');

    mockAppContext(state);
    const again = open();
    act(() => again.result.current.handleRankingView('general'));
    again.unmount();
    expect(open().result.current.selectedMatchday).toBe('Jornada 2');
  });

  it('espera a las jornadas para no enseñar una tabla que luego salta', () => {
    const state = { ...appState(), loadingLeaderboard: false };
    mockAppContext({ ...state, loadingMatchdays: true });
    expect(renderHook(() => useLeaderboard()).result.current.loading).toBe(true);
    mockAppContext({ ...state, loadingMatchdays: false });
    expect(renderHook(() => useLeaderboard()).result.current.loading).toBe(false);
  });

  it('dice quién ha subido con la última jornada, solo en la general y sin puntos de fuera de ella', () => {
    const day = (label: string, current: boolean, pointsByPrediction: Record<string, number>) => ({
      label,
      current,
      finished: !current,
      pointsByPrediction,
    });
    // Elena (2) iba segunda con 90 y suma 30; Carlos (1) baja.
    const state = {
      ...appState(),
      activeGroupPichichi: false,
      activeGroupPoolFormat: 'MATCH_DAY',
      leaderboardMatchdays: [
        day('Jornada 1', false, { '1': 100, '2': 90 }),
        day('Jornada 2', true, { '2': 30 }),
      ],
    };
    mockAppContext(state);
    const { result } = renderHook(() => useLeaderboard());
    const moves = () => Object.fromEntries(result.current.results.map((r) => [r.name, r.moved]));
    expect(moves()).toEqual({ Elena: 1, Carlos: -1, Moroso: undefined });
    act(() => result.current.handleRankingView('matchday'));
    expect(moves()).toEqual({ Elena: undefined, Carlos: undefined, Moroso: undefined });

    mockAppContext({ ...state, activeGroupScorerPick: true });
    const withScorer = renderHook(() => useLeaderboard());
    expect(withScorer.result.current.results.every((r) => r.moved === undefined)).toBe(true);

    // En la temporada completa el total también trae zonas y cuadro.
    mockAppContext({ ...state, leagueKind: 'season' });
    const season = renderHook(() => useLeaderboard());
    expect(season.result.current.results.every((r) => r.moved === undefined)).toBe(true);
  });

  it('espera a saber qué liga es, pero no a los partidos de la competición', () => {
    const state = { ...appState(), loadingLeaderboard: false, loadingMatchdays: false };
    mockAppContext({ ...state, loadingGroup: true });
    expect(renderHook(() => useLeaderboard()).result.current.loading).toBe(true);
    mockAppContext({ ...state, loadingGroup: false, loading: true });
    expect(renderHook(() => useLeaderboard()).result.current.loading).toBe(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalCreateObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        value: originalCreateObjectURL,
      });
    } else {
      Reflect.deleteProperty(URL, 'createObjectURL');
    }
    document.body.replaceChildren();
  });

  it('ordena por total descendente y envía participantes pendientes de pago al final', () => {
    const { result } = renderHook(() => useLeaderboard());

    const { results } = result.current;
    expect(results).toHaveLength(3);

    // 1º Elena (120 pts, pagado)
    expect(results[0].name).toBe('Elena');
    expect(results[0].rank).toBe(1);
    expect(results[0].paid).toBe(true);

    // 2º Carlos (100 pts, pagado)
    expect(results[1].name).toBe('Carlos');
    expect(results[1].rank).toBe(2);
    expect(results[1].paid).toBe(true);

    // 3º Moroso (150 pts pero pending: true -> enviado al final sin rank)
    expect(results[2].name).toBe('Moroso');
    expect(results[2].paid).toBe(false);
  });

  it('permite cambiar la columna de ordenación', () => {
    const { result } = renderHook(() => useLeaderboard());

    act(() => {
      result.current.handleSort('matchPoints');
    });

    expect(result.current.sortColumn).toBe('matchPoints');
  });

  it.each([
    { adminIds: [20, 10], canAdminister: true },
    { adminIds: [20, 30], canAdminister: false },
  ])('comprueba el permiso de administración con $adminIds', ({ adminIds, canAdminister }) => {
    mockAppContext({
      leaderboardData: mockLeaderboardData,
      userId: 10,
      activeGroupAdminIds: adminIds,
    });
    const { result } = renderHook(() => useLeaderboard());

    expect(result.current.isLeagueAdmin).toBe(canAdminister);
  });

  it('carga los puntos de la jornada actual y permite navegar entre jornadas', () => {
    mockAppContext({
      leaderboardData: mockLeaderboardData,
      leaderboardMatchdays: [
        {
          label: 'Jornada 1',
          current: false,
          finished: true,
          matchCount: 2,
          pointsByPrediction: { 1: 1, 2: 2 },
        },
        {
          label: 'Jornada 2',
          current: true,
          finished: false,
          matchCount: 2,
          pointsByPrediction: { 1: 3, 2: 5 },
        },
      ],
      loading: false,
      activeGroupName: 'Liga Amigos',
      activeGroupId: 10,
      activeGroupPichichi: true,
      activeGroupPoolFormat: 'MATCH_DAY',
      leagueKind: 'matchday',
      activeGroupAdminIds: [10],
      userId: 10,
      userName: 'Carlos',
    });

    const { result } = renderHook(() => useLeaderboard());

    expect(result.current.selectedMatchday).toBe('Jornada 2');
    expect(result.current.matchdayStats?.myPoints).toBe(3);
    expect(result.current.matchdayStats?.leader?.name).toBe('Elena');

    const carlos = result.current.results.find((row) => row.name === 'Carlos');
    expect(carlos?.points.matchday).toBe(3);

    act(() => {
      result.current.handleStepMatchday(-1);
    });

    expect(result.current.selectedMatchday).toBe('Jornada 1');

    const carlosJornada1 = result.current.results.find((row) => row.name === 'Carlos');
    expect(carlosJornada1?.points.matchday).toBe(1);
    const elenaJornada1 = result.current.results.find((row) => row.name === 'Elena');
    expect(elenaJornada1?.points.matchday).toBe(2);
  });

  it('al cambiar de jornada ordena por sus puntos y la general sigue disponible', () => {
    mockAppContext({
      leaderboardData: mockLeaderboardData,
      leaderboardMatchdays: [
        {
          label: 'Jornada 1',
          current: false,
          finished: true,
          matchCount: 2,
          pointsByPrediction: { 1: 6, 2: 2 },
        },
        {
          label: 'Jornada 2',
          current: true,
          finished: false,
          matchCount: 2,
          pointsByPrediction: { 1: 3, 2: 5 },
        },
      ],
      loading: false,
      activeGroupName: 'Liga Amigos',
      activeGroupId: 10,
      activeGroupPichichi: false,
      activeGroupPoolFormat: 'MATCH_DAY',
      leagueKind: 'matchday',
      activeGroupAdminIds: [10],
      userId: 10,
      userName: 'Carlos',
    });

    const { result } = renderHook(() => useLeaderboard());
    const paidNames = () => result.current.validResults.map((row) => row.name);

    // Al entrar, la general: Elena (120) por delante de Carlos (100); Carlos va 2º en la jornada 2.
    expect(result.current.sortColumn).toBe('total');
    expect(paidNames()).toEqual(['Elena', 'Carlos']);
    expect(result.current.matchdayStats?.myRank).toBe(2);

    act(() => {
      result.current.handleStepMatchday(-1);
    });

    expect(result.current.sortColumn).toBe('matchday');
    expect(paidNames()).toEqual(['Carlos', 'Elena']);
    expect(result.current.validResults[0].rank).toBe(1);
    expect(result.current.matchdayStats?.myRank).toBe(1);
    // La imagen para compartir sigue con la general.
    expect(result.current.generalValidResults.map((row) => row.name)).toEqual(['Elena', 'Carlos']);

    act(() => {
      result.current.handleRankingView('general');
    });

    expect(paidNames()).toEqual(['Elena', 'Carlos']);
  });

  it('comparte la clasificación como archivo PNG sin convertirla a Base64', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    const canvas = document.createElement('canvas');
    const toBlob = vi.fn((callback: BlobCallback) => callback(blob));
    Object.defineProperty(canvas, 'toBlob', { configurable: true, value: toBlob });
    vi.mocked(drawRanking).mockResolvedValue(canvas);

    const canShare = vi.fn(() => true);
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare });
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });

    const { result } = renderHook(() => useLeaderboard());
    await act(async () => result.current.handleShare());

    // Quien no ha pagado no sale en la imagen.
    const [{ rows, leagueName }] = vi.mocked(drawRanking).mock.lastCall!;
    expect(leagueName).toBe('Liga Amigos');
    expect(rows.map((row) => row.name)).toEqual(['Elena', 'Carlos']);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png');
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        files: [expect.objectContaining({ name: 'Clasificacion_Porra.png' })],
      }),
    );
  });

  it('descarga la imagen si el navegador no permite compartir archivos', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    const canvas = document.createElement('canvas');
    Object.defineProperty(canvas, 'toBlob', {
      configurable: true,
      value: vi.fn((callback: BlobCallback) => callback(blob)),
    });
    vi.mocked(drawRanking).mockResolvedValue(canvas);

    Object.defineProperty(navigator, 'canShare', { configurable: true, value: vi.fn(() => false) });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createObjectURL = vi.fn(() => 'blob:leaderboard');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });

    const { result } = renderHook(() => useLeaderboard());
    await act(async () => result.current.handleShare());

    expect(click).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledWith(blob);
  });

  it('descarga la imagen si falla la hoja nativa de compartir', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    const canvas = document.createElement('canvas');
    Object.defineProperty(canvas, 'toBlob', {
      configurable: true,
      value: vi.fn((callback: BlobCallback) => callback(blob)),
    });
    vi.mocked(drawRanking).mockResolvedValue(canvas);

    Object.defineProperty(navigator, 'canShare', { configurable: true, value: vi.fn(() => true) });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: vi.fn().mockRejectedValue(new Error('No se pudo abrir el menú de compartir')),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const createObjectURL = vi.fn(() => 'blob:leaderboard');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });

    const { result } = renderHook(() => useLeaderboard());
    await act(async () => result.current.handleShare());

    expect(click).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledWith(blob);
  });
});
