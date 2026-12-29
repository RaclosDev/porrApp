import { appState, useTournamentData, type AppState } from '../context/leagueDataMock';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBracket } from '../../hooks/useBracket';
import { useBracketDraft } from '../../context/AppContext';
import * as api from '../../services/api';
import {
  defaultBracketState,
  getDefaultBracketState,
  type BracketState,
} from '../../store/useAppStore';
import type { PredictionSaved, PredictionSummary } from '../../types/api';
import { ApiError } from '../../services/apiError';
import { noteServerDate, resetServerClockForTests } from '../../services/serverClock';
import { buildR32FromGroups, reconstructBracketState } from '../../utils/bracketDraft';
import { askChoice } from '../../utils/confirmAction';
import { readJsonDraft, writeDraft } from '../../utils/drafts';

vi.mock('../../context/AppContext', () => ({ useBracketDraft: vi.fn() }));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../utils/confirmAction', () => ({ askChoice: vi.fn(async () => false) }));
vi.mock('../../services/api', () => ({
  createPrediction: vi.fn(),
  fetchMyPredictions: vi.fn(),
  getAuthToken: () => 'jwt',
}));

const prediction = (groupId: number, champion: string) =>
  ({
    key: `p${groupId}`,
    groupId,
    predictionName: `Porra ${groupId}`,
    data: { champion, scorer: 'Goleador' },
  }) as unknown as PredictionSummary;

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const completedBracket = (): BracketState => {
  const state: BracketState = structuredClone(defaultBracketState);
  for (const side of ['left', 'right'] as const) {
    state.r32[side].forEach((match, i) => {
      match.home = { name: `${side}${i * 2}` };
      match.away = { name: `${side}${i * 2 + 1}` };
    });
    const rounds = [state.r32, state.r16, state.qf, state.sf];
    for (let round = 1; round < rounds.length; round++) {
      rounds[round][side].forEach((match, i) => {
        match.home = rounds[round - 1][side][i * 2].home;
        match.away = rounds[round - 1][side][i * 2 + 1].home;
      });
    }
  }
  state.final = { id: 'FINAL', home: state.sf.left[0].home, away: state.sf.right[0].home };
  state.thirdPlaceMatch = {
    id: 'THIRD',
    home: state.sf.left[0].away,
    away: state.sf.right[0].away,
  };
  state.champion = state.final.away;
  state.thirdPlaceWinner = state.thirdPlaceMatch.away;
  return state;
};

describe('useBracket: hidratación desde fetchMyPredictions', () => {
  let context: Record<string, unknown>;
  const setBracketState = vi.fn();
  const setTopScorer = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>{children}</MemoryRouter>
  );

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    context = {
      bracketState: defaultBracketState,
      setBracketState,
      userName: 'Ana',
      setUserName: vi.fn(),
      userId: '7',
      topScorer: '',
      setTopScorer,
      isAuthenticated: true,
      activeGroupId: '10',
      fetchData: vi.fn(),
      groupOdds: {},
      activeGroupPoolFormat: 'FULL_BRACKET',
      officialPoints: {},
      activeGroupPichichi: true,
      participantsHashes: [],
    };
    appState.mockImplementation(() => context as unknown as AppState);
    // Los datos del Mundial también salen del mismo objeto.
    useTournamentData.mockImplementation(
      () =>
        ({
          groupOdds: context.groupOdds,
          groupStandings: context.officialPoints,
        }) as unknown as ReturnType<typeof useTournamentData>,
    );
    // El borrador del cuadro lee del mismo objeto, para que los tests puedan cambiarlo.
    vi.mocked(useBracketDraft).mockImplementation(
      () => context as unknown as ReturnType<typeof useBracketDraft>,
    );
  });

  const champion = (call: unknown[]) => (call[0] as BracketState).champion?.name;

  it('keeps the historical layout when restarting an unversioned prediction from groups', () => {
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    context.bracketState = { ...getDefaultBracketState(1), topologyVersion: undefined };
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    act(() => result.current.handleResetToGroupStage());
    const reset = setBracketState.mock.calls[
      setBracketState.mock.calls.length - 1
    ][0] as BracketState;
    expect(reset.topologyVersion).toBe(1);
    expect(reset.r32.left[3].home?.name).toBe('1º Grupo C');
    expect(reset.r32.right[0].home?.name).toBe('2º Grupo K');
    scroll.mockRestore();
  });

  it.each([1, 2] as const)(
    'applies group positions and third-place slots using version %s',
    (version) => {
      const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      context.bracketState = getDefaultBracketState(version);
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
      const { result } = renderHook(() => useBracket(), { wrapper });
      const groups = Object.fromEntries(
        'ABCDEFGHIJKL'
          .split('')
          .map((g) => [g, { first: `${g}1`, second: `${g}2`, third: `${g}3` }]),
      );
      const thirds = 'ABCDEFGH'.split('').map((g) => `${g}3`);
      act(() => result.current.handleGroupStageComplete(groups, thirds));
      const state = setBracketState.mock.calls[
        setBracketState.mock.calls.length - 1
      ][0] as BracketState;
      expect(state.topologyVersion).toBe(version);
      const a = version === 2 ? state.r32.right[2] : state.r32.left[6];
      const d = version === 2 ? state.r32.left[6] : state.r32.right[2];
      expect(a.home?.name).toBe('A1');
      expect(d.home?.name).toBe('D1');
      expect(['C3', 'E3', 'F3', 'H3']).toContain(a.away?.name);
      expect(['B3', 'E3', 'F3']).toContain(d.away?.name);
      scroll.mockRestore();
    },
  );

  it.each([undefined, 1, 2] as const)(
    'saves and hydrates topology %s without reinterpreting its branches',
    async (version) => {
      const state = completedBracket();
      state.topologyVersion = version;
      context.bracketState = state;
      context.activeGroupPichichi = false;
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
      const { result } = renderHook(() => useBracket(), { wrapper });
      act(() => result.current.setPredictionName('Versionada'));
      await act(() => result.current.generatePredictionData());
      const payload = vi.mocked(api.createPrediction).mock.calls[0][0];
      expect(payload.topologyVersion).toBe(version ?? 1);
      expect(payload.r32?.[0]).toEqual(['left0', 'left1']);
      expect(payload.r32?.[8]).toEqual(['right0', 'right1']);
    },
  );

  it.each([undefined, 2] as const)(
    'hydrates saved version %s without defaulting to the newest version',
    async (version) => {
      const saved = prediction(10, 'Brasil');
      saved.data!.topologyVersion = version;
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([saved]);
      renderHook(() => useBracket(), { wrapper });
      await waitFor(() => expect(setBracketState).toHaveBeenCalledTimes(1));
      expect(setBracketState.mock.calls[0][0].topologyVersion).toBe(version ?? 1);
    },
  );

  it('hidrata una sola vez por liga aunque cambien sus dependencias', async () => {
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([prediction(10, 'Brasil')]);
    const { result, rerender } = renderHook(() => useBracket(), { wrapper });

    await waitFor(() => expect(setBracketState).toHaveBeenCalledTimes(1));
    expect(champion(setBracketState.mock.calls[0])).toBe('Brasil');
    expect(result.current.predictionName).toBe('Porra 10');

    // El usuario edita y llegan datos nuevos del contexto: no se vuelve a pedir ni a pisar.
    context = {
      ...context,
      bracketState: { ...defaultBracketState, champion: { name: 'España' } },
      participantsHashes: [{ key: 'x' }],
      groupOdds: { A: [] },
    };
    rerender();
    await act(async () => {});
    expect(api.fetchMyPredictions).toHaveBeenCalledTimes(1);
    expect(setBracketState).toHaveBeenCalledTimes(1);
  });

  it('no pisa un borrador local distinto', async () => {
    context.bracketState = { ...defaultBracketState, champion: { name: 'España' } };
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([prediction(10, 'Brasil')]);
    const { result } = renderHook(() => useBracket(), { wrapper });

    await waitFor(() => expect(result.current.savedPredictionId).toBe('p10'));
    expect(setBracketState).not.toHaveBeenCalled();
    expect(askChoice).toHaveBeenCalledTimes(1);
  });

  it('no importa la única predicción si pertenece a otra liga', async () => {
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([prediction(20, 'Brasil')]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    await act(async () => {});
    expect(result.current.savedPredictionId).toBeNull();
    expect(result.current.predictionName).toBe('');
    expect(setBracketState).not.toHaveBeenCalled();
    expect(setTopScorer).not.toHaveBeenCalled();
    expect(readJsonDraft('groups', '10', '7')).toBeUndefined();
  });

  it('una predicción sin liga no se asigna a ninguna liga', async () => {
    context.activeGroupId = '1';
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([
      { ...prediction(1, 'Brasil'), groupId: null },
    ]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    await act(async () => {});
    expect(result.current.savedPredictionId).toBeNull();
  });

  it('el fallback de participantes usa userId antes que un nombre compartido', async () => {
    context.participantsHashes = [
      { ...prediction(10, 'Francia'), key: 'ajena', userId: 8, participantName: 'Ana' },
      { ...prediction(10, 'Brasil'), key: 'propia', userId: 7, participantName: 'Ana' },
    ];
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    await waitFor(() => expect(result.current.savedPredictionId).toBe('propia'));
  });

  it('hidrata terceros remotos cuando no existe un borrador local', async () => {
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([
      { ...prediction(10, 'Brasil'), data: { thirds: ['Chequia'] } },
    ]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    await waitFor(() => expect(result.current.savedThirdsDraft).toEqual(['Chequia']));
    expect(readJsonDraft('advancing', '10', '7')).toEqual(['Chequia']);
  });

  it('no recupera terceros del cuadro cuando el borrador local está vaciado', async () => {
    context.bracketState = completedBracket();
    writeDraft('advancing', '10', '7', []);
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    await act(async () => {});
    expect(readJsonDraft('advancing', '10', '7')).toEqual([]);
    expect(result.current.savedThirdsDraft).toEqual([]);
  });

  it('descarta la respuesta si la liga activa cambia mientras llega', async () => {
    const first = deferred<PredictionSummary[]>();
    vi.mocked(api.fetchMyPredictions).mockReturnValueOnce(first.promise).mockResolvedValueOnce([]);
    const { result, rerender } = renderHook(() => useBracket(), { wrapper });

    context = { ...context, activeGroupId: '20' };
    rerender();
    await act(async () => {
      first.resolve([prediction(10, 'Brasil'), prediction(30, 'Francia')]);
    });

    expect(api.fetchMyPredictions).toHaveBeenCalledTimes(2);
    expect(setBracketState).not.toHaveBeenCalled();
    expect(setTopScorer).not.toHaveBeenCalled();
    expect(result.current.predictionName).toBe('');
    expect(result.current.savedPredictionId).toBeNull();
  });

  it('vuelve a hidratar al entrar en otra liga', async () => {
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([
      prediction(10, 'Brasil'),
      prediction(20, 'Francia'),
    ]);
    const { rerender } = renderHook(() => useBracket(), { wrapper });
    await waitFor(() => expect(setBracketState).toHaveBeenCalledTimes(1));

    context = { ...context, activeGroupId: '20' };
    rerender();
    await waitFor(() => expect(setBracketState).toHaveBeenCalledTimes(2));
    expect(champion(setBracketState.mock.calls[1])).toBe('Francia');
  });

  it.each([0, 1, 2])(
    'cambiar el ganador de ronda %s limpia solo su camino posterior',
    async (round) => {
      const original = completedBracket();
      context.bracketState = original;
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
      const { result } = renderHook(() => useBracket(), { wrapper });
      await act(async () => {});
      const source = [original.r32, original.r16, original.qf][round].left[0];
      act(() => result.current.advanceTeam(source.away, 'left', round, 0));
      const next = setBracketState.mock.lastCall?.[0] as BracketState;
      expect([next.r16, next.qf, next.sf][round].left[0].home).toEqual(source.away);
      for (const downstream of [next.qf, next.sf].slice(round)) {
        expect(downstream.left[0].home).toBeNull();
      }
      expect(next.final?.home).toBeNull();
      expect(next.thirdPlaceMatch?.home).toBeNull();
      expect(next.champion).toEqual(original.champion);
      expect(next.thirdPlaceWinner).toEqual(original.thirdPlaceWinner);
      expect(next.r16.right).toEqual(original.r16.right);
      expect(next.sf.right).toEqual(original.sf.right);
      expect(original.final?.home?.name).toBe('left0');
    },
  );

  it('cambiar una semifinal actualiza final/tercero sin borrar el podio elegido de la otra rama', async () => {
    const original = completedBracket();
    context.bracketState = original;
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    await act(async () => {});
    act(() => result.current.advanceTeam(original.sf.left[0].away, 'left', 3, 0));
    const next = setBracketState.mock.lastCall?.[0] as BracketState;
    expect(next.final?.home).toEqual(original.sf.left[0].away);
    expect(next.thirdPlaceMatch?.home).toEqual(original.sf.left[0].home);
    expect(next.champion).toEqual(original.champion);
    expect(next.thirdPlaceWinner).toEqual(original.thirdPlaceWinner);
  });

  it('cambiar un participante R32 elimina sus avances pero conserva al ganador si era el rival', async () => {
    const original = completedBracket();
    context.bracketState = original;
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    await act(async () => {});
    act(() => result.current.setR32Team('Nuevo', 'left', 0, false));
    const losingSlot = setBracketState.mock.lastCall?.[0] as BracketState;
    expect(losingSlot.final).toEqual(original.final);
    act(() => result.current.setR32Team('Nuevo', 'left', 0, true));
    const winningSlot = setBracketState.mock.lastCall?.[0] as BracketState;
    expect(winningSlot.r16.left[0].home).toBeNull();
    expect(winningSlot.final?.home).toBeNull();
    expect(winningSlot.champion).toEqual(original.champion);
  });

  it('repetir la selección de semifinal conserva el podio completo', async () => {
    const original = completedBracket();
    context.bracketState = original;
    vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
    const { result } = renderHook(() => useBracket(), { wrapper });
    await act(async () => {});
    act(() => result.current.advanceTeam(original.sf.left[0].home, 'left', 3, 0));
    expect(setBracketState.mock.lastCall?.[0]).toEqual(original);
  });

  describe('qué se enseña: lo guardado o lo de aquí', () => {
    const NOW = 1_800_000_000_000;
    const MINUTE = 60_000;
    const letters = 'ABCDEFGHIJKL'.split('');
    const bestThirds = 'ABCDEFGH'.split('').map((g) => `${g}3`);
    const groupsWith = (first = 'A1') =>
      Object.fromEntries(
        letters.map((g) => [
          g,
          { first: g === 'A' ? first : `${g}1`, second: `${g}2`, third: `${g}3` },
        ]),
      );
    /** Porra entera guardada hace diez minutos. */
    const stored = (first = 'A1', chosenAt: number | null = NOW - 10 * MINUTE) => {
      const groups = groupsWith(first);
      const lists = Object.fromEntries(
        letters.map((g) => [g, [groups[g].first, groups[g].second, groups[g].third]]),
      );
      return {
        ...prediction(10, 'B1'),
        chosenAt,
        predictionName: 'Porra 10',
        data: {
          topologyVersion: 2,
          scorer: 'Goleador',
          champion: 'B1',
          groups: lists,
          thirds: bestThirds,
          r32: buildR32FromGroups(lists, bestThirds, 2),
        },
      } as unknown as PredictionSummary;
    };
    const fromStored = (first = 'A1') =>
      reconstructBracketState(stored(first).data as never) as BracketState;
    const half = { A: { first: 'A4', second: 'A2', third: '' } };
    const BEFORE = { at: NOW - 60 * MINUTE };
    const AFTER = { at: NOW - MINUTE };
    /** Fecha del guardado de `stored`. */
    const SAVED = NOW - 10 * MINUTE;

    const KANE = { scorer: 'Kane', name: 'Porra 10' };

    interface Case {
      groups?: Record<string, unknown>;
      thirds?: string[];
      bracket?: BracketState;
      extra?: { scorer: string; name: string };
      /** Última edición aquí; `null`, sin tocar; sin dato, borrador de antes de apuntarla. */
      edited?: object | null;
      saved?: PredictionSummary;
      knockoutsOnly?: boolean;
      locked?: boolean;
      /** Liga a la que pertenece el borrador. */
      league?: string;
    }
    const shows: [string, Case, 'saved' | 'local' | 'ask'][] = [
      ['nada aquí', {}, 'saved'],
      ['lo mismo que lo guardado', { groups: groupsWith(), thirds: bestThirds }, 'saved'],
      [
        'los mismos grupos con el cuadro vaciado, tocado después',
        { groups: groupsWith(), thirds: bestThirds, edited: AFTER },
        'saved',
      ],
      ['grupos a medias de antes', { groups: half, edited: BEFORE }, 'saved'],
      ['grupos a medias de después', { groups: half, edited: AFTER }, 'local'],
      ['grupos a medias sin fecha', { groups: half }, 'ask'],
      [
        'un puesto cambiado después',
        { groups: groupsWith('A4'), thirds: bestThirds, edited: AFTER },
        'local',
      ],
      [
        'un puesto cambiado antes',
        { groups: groupsWith('A4'), thirds: bestThirds, edited: BEFORE },
        'saved',
      ],
      [
        'un tercero cambiado después',
        { groups: groupsWith(), thirds: [...bestThirds.slice(1), 'L3'], edited: AFTER },
        'local',
      ],
      [
        'todos los terceros quitados después',
        { groups: groupsWith(), thirds: [], edited: AFTER },
        'local',
      ],
      [
        'una copia sin tocar de una porra que se cambió en otro dispositivo',
        { groups: groupsWith('A4'), thirds: bestThirds, bracket: fromStored('A4'), edited: null },
        'saved',
      ],
      ['un cuadro completo de antes', { bracket: completedBracket(), edited: BEFORE }, 'saved'],
      ['un cuadro completo de después', { bracket: completedBracket(), edited: AFTER }, 'local'],
      ['un cuadro completo sin fecha', { bracket: completedBracket() }, 'ask'],
      [
        'un cambio justo tras guardar, con el reloj del servidor algo atrasado',
        { groups: half, edited: { at: NOW - 10 * MINUTE - 1500 } },
        'local',
      ],
      [
        'un cambio hecho sin saber la hora del servidor',
        { groups: half, edited: { device: NOW - MINUTE } },
        'local',
      ],
      [
        'un cambio, y lo guardado no tiene fecha',
        { groups: half, edited: AFTER, saved: stored('A1', null) },
        'ask',
      ],
      [
        'solo grupos en «Solo eliminatorias»',
        { groups: half, edited: AFTER, knockoutsOnly: true },
        'saved',
      ],
      [
        'un cuadro de después en «Solo eliminatorias»',
        { bracket: completedBracket(), edited: AFTER, knockoutsOnly: true },
        'local',
      ],
      ['un borrador de otra liga', { groups: half, edited: AFTER, league: '20' }, 'saved'],
      ['solo el pichichi cambiado después', { extra: KANE, edited: AFTER }, 'local'],
      ['solo el pichichi cambiado antes', { extra: KANE, edited: BEFORE }, 'saved'],
      ['solo el pichichi, sin fecha', { extra: KANE }, 'ask'],
      [
        'editado sobre ese guardado, con la hora del móvil atrasada',
        { groups: half, edited: { ...BEFORE, saves: [SAVED] } },
        'local',
      ],
      [
        'ya se eligió seguir con lo de aquí',
        { groups: half, edited: { device: 0, saves: [SAVED] } },
        'local',
      ],
      [
        'se eligió seguir con lo de aquí y se ha vuelto a guardar en otro',
        { groups: half, edited: { device: 0, saves: [SAVED - MINUTE] } },
        'ask',
      ],
      [
        'recién guardado aquí, y la respuesta es de antes',
        { groups: groupsWith('A4'), thirds: bestThirds, edited: { saves: [SAVED + 1] } },
        'local',
      ],
      [
        'con el envío en camino',
        { groups: half, edited: { ...AFTER, saves: [SAVED, NOW - 1000] } },
        'local',
      ],
      [
        'copia guardada aquí y luego en otro',
        { groups: half, edited: { saves: [SAVED - 1] } },
        'saved',
      ],
      ['el plazo cerrado y nada distinto aquí', { groups: groupsWith(), locked: true }, 'saved'],
    ];

    const arrange = ({
      groups,
      thirds,
      bracket,
      extra,
      edited,
      knockoutsOnly,
      locked,
      league = '10',
    }: Case) => {
      if (groups) writeDraft('groups', league, '7', groups);
      if (thirds) writeDraft('advancing', league, '7', thirds);
      if (extra) writeDraft('bracketextra', league, '7', extra);
      if (edited !== undefined) writeDraft('bracketedited', league, '7', edited);
      if (bracket) context.bracketState = bracket;
      if (knockoutsOnly) context.activeGroupPoolFormat = 'KNOCKOUTS_ONLY';
      context.activeGroupIsLocked = Boolean(locked);
    };
    const localDrafts = () =>
      ['groups', 'advancing'].map((kind) => readJsonDraft(kind as 'groups', '10', '7'));

    beforeEach(() => {
      vi.spyOn(Date, 'now').mockReturnValue(NOW);
      noteServerDate(new Date(NOW).toUTCString());
    });
    afterEach(() => {
      vi.mocked(Date.now).mockRestore();
      resetServerClockForTests();
    });

    it.each(shows)('%s', async (_, local, expected) => {
      arrange(local);
      const before = localDrafts();
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([local.saved ?? stored()]);
      const { result } = renderHook(() => useBracket(), { wrapper });
      expect(result.current.hydrationPending).toBe(true);
      await waitFor(() => expect(result.current.savedPredictionId).toBe('p10'));
      await act(async () => {});

      expect(askChoice).toHaveBeenCalledTimes(expected === 'ask' ? 1 : 0);
      expect(result.current.hydrationPending).toBe(false);
      if (expected === 'saved') {
        // Entera: cuadro, grupos y terceros, y queda como sin tocar.
        expect(champion(setBracketState.mock.lastCall ?? [])).toBe('B1');
        expect(readJsonDraft('groups', '10', '7')).toEqual(groupsWith());
        expect(readJsonDraft('advancing', '10', '7')).toEqual(bestThirds);
        expect(setTopScorer).toHaveBeenLastCalledWith('Goleador');
        expect(readJsonDraft('bracketedited', '10', '7')).toEqual({
          saves: [(local.saved ?? stored()).chosenAt],
        });
      } else {
        expect(setBracketState).not.toHaveBeenCalled();
        if (local.groups) expect(localDrafts()).toEqual(before);
        expect(setTopScorer).toHaveBeenLastCalledWith(local.extra?.scorer ?? 'Goleador');
      }
    });

    it('cerrada con cambios sin guardar: lo dice, los conserva y vuelven si la liga reabre', async () => {
      arrange({ groups: half, edited: AFTER, locked: true });
      const before = localDrafts();
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([stored()]);
      const { result, rerender } = renderHook(() => useBracket(), { wrapper });
      await waitFor(() => expect(result.current.unsent).toBe(true));
      expect(result.current.savedPredictionId).toBe('p10');
      expect(askChoice).not.toHaveBeenCalled();

      context.activeGroupIsLocked = false;
      rerender();
      await waitFor(() => expect(result.current.hydrationPending).toBe(false));
      expect(result.current.unsent).toBe(false);
      expect(setBracketState).not.toHaveBeenCalled();
      expect(localDrafts()).toEqual(before);
      expect(api.fetchMyPredictions).toHaveBeenCalledTimes(2);
    });

    it('guardada al filo del cierre: al llegar la respuesta ya no dice que falta', async () => {
      arrange({ groups: half, edited: AFTER, locked: true });
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([stored()]);
      const { result, rerender } = renderHook(() => useBracket(), { wrapper });
      await waitFor(() => expect(result.current.unsent).toBe(true));
      writeDraft('bracketedited', '10', '7', { saves: [NOW] });
      rerender();
      expect(result.current.unsent).toBe(false);
    });

    it.each([
      ['a medias', { groups: half, edited: AFTER }],
      ['completo', { groups: groupsWith(), thirds: bestThirds, bracket: completedBracket() }],
    ])('sin porra guardada se sigue con lo de aquí: %s', async (_, local) => {
      arrange(local);
      const before = localDrafts();
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
      const { result } = renderHook(() => useBracket(), { wrapper });
      await waitFor(() => expect(result.current.hydrationPending).toBe(false));
      expect(askChoice).not.toHaveBeenCalled();
      expect(setBracketState).not.toHaveBeenCalled();
      expect(localDrafts()).toEqual(before);
    });

    it('si se pregunta y se elige la guardada, se pone entera', async () => {
      arrange({ groups: half });
      vi.mocked(askChoice).mockResolvedValueOnce(true);
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([stored()]);
      const { result } = renderHook(() => useBracket(), { wrapper });
      await waitFor(() => expect(result.current.hydrationPending).toBe(false));
      expect(champion(setBracketState.mock.lastCall ?? [])).toBe('B1');
      expect(readJsonDraft('groups', '10', '7')).toEqual(groupsWith());
    });

    it('«Seguir con la de aquí» no vuelve a preguntarse', async () => {
      arrange({ groups: half });
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([stored()]);
      for (let visit = 0; visit < 2; visit++) {
        const { result, unmount } = renderHook(() => useBracket(), { wrapper });
        await waitFor(() => expect(result.current.hydrationPending).toBe(false));
        unmount();
      }
      expect(askChoice).toHaveBeenCalledTimes(1);
    });

    it('cerrar la pregunta al abrir deja lo de aquí, y al guardar se vuelve a preguntar', async () => {
      arrange({ groups: half });
      vi.mocked(askChoice).mockResolvedValueOnce(null);
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([stored()]);
      const { result } = renderHook(() => useBracket(), { wrapper });
      await waitFor(() => expect(result.current.hydrationPending).toBe(false));
      expect(setBracketState).not.toHaveBeenCalled();
      expect(readJsonDraft('groups', '10', '7')).toEqual(half);
      // Sin el guardado que no se ha aceptado, el servidor rechaza el envío y se pregunta.
      expect(readJsonDraft('bracketedited', '10', '7')).toEqual({ device: 0, saves: [] });
    });

    describe('guardada en otro dispositivo con la pantalla abierta', () => {
      const newer = { ...stored('A4', NOW - MINUTE), predictionName: 'Otra' };
      newer.data = { ...newer.data, scorer: 'Kane', champion: 'C1' };
      const open = async () => {
        context.topScorer = 'Goleador';
        vi.mocked(api.fetchMyPredictions).mockResolvedValue([stored()]);
        const hook = renderHook(({ latest }) => useBracket(latest), {
          wrapper,
          initialProps: { latest: stored() },
        });
        await waitFor(() => expect(hook.result.current.hydrationPending).toBe(false));
        context = { ...context, bracketState: setBracketState.mock.lastCall?.[0] };
        hook.rerender({ latest: stored() });
        setBracketState.mockClear();
        vi.mocked(api.fetchMyPredictions).mockResolvedValue([newer]);
        return hook;
      };
      const elsewhere = () => new ApiError(409, 'Guardada en otro dispositivo');

      it('sin nada por guardar aquí, se enseña entera', async () => {
        const { result, rerender } = await open();
        rerender({ latest: newer });
        await waitFor(() => expect(champion(setBracketState.mock.lastCall ?? [])).toBe('C1'));
        expect(setTopScorer).toHaveBeenLastCalledWith('Kane');
        expect(result.current.predictionName).toBe('Otra');
        expect(readJsonDraft('groups', '10', '7')).toEqual(groupsWith('A4'));
        expect(askChoice).not.toHaveBeenCalled();
      });

      it('con algo por guardar aquí, no se toca', async () => {
        const { result, rerender } = await open();
        act(() => result.current.setTopScorer('Mío'));
        rerender({ latest: newer });
        await act(async () => {});
        expect(setBracketState).not.toHaveBeenCalled();
        expect(setTopScorer).toHaveBeenLastCalledWith('Mío');
      });

      it.each([
        ['usar la guardada: no se envía nada más', true],
        ['seguir con la de aquí: se guarda a sabiendas', false],
      ])('al guardar pregunta; %s', async (_, useSaved) => {
        const { result } = await open();
        act(() => result.current.setPredictionName('Mía'));
        vi.mocked(askChoice).mockResolvedValueOnce(useSaved);
        vi.mocked(api.createPrediction)
          .mockRejectedValueOnce(elsewhere())
          .mockResolvedValue({ chosenAt: NOW } as PredictionSaved);
        await act(() => result.current.generatePredictionData());

        const sent = vi.mocked(api.createPrediction).mock.calls.map(([data]) => data);
        expect(sent[0]).toMatchObject({ knownSaves: [SAVED], chosenAt: NOW });
        expect(askChoice).toHaveBeenCalledTimes(1);
        expect(result.current.hasUnsavedChanges).toBe(false);
        if (useSaved) {
          expect(sent).toHaveLength(1);
          expect(champion(setBracketState.mock.lastCall ?? [])).toBe('C1');
          expect(result.current.predictionName).toBe('Otra');
        } else {
          expect(sent[1]).toMatchObject({ prediction: 'Mía', knownSaves: [NOW - MINUTE] });
          expect(setBracketState).not.toHaveBeenCalled();
        }
      });

      it('cerrar la pregunta al guardar no envía ni descarta nada, y se vuelve a preguntar', async () => {
        const { result, unmount } = await open();
        act(() => result.current.setPredictionName('Mía'));
        vi.mocked(askChoice).mockResolvedValue(null);
        vi.mocked(api.createPrediction).mockRejectedValue(elsewhere());
        for (let tries = 1; tries <= 2; tries++) {
          await act(() => result.current.generatePredictionData());
          expect(api.createPrediction).toHaveBeenCalledTimes(tries);
          expect(askChoice).toHaveBeenCalledTimes(tries);
          expect(result.current.hasUnsavedChanges).toBe(true);
          expect(result.current.predictionName).toBe('Mía');
        }
        expect(setBracketState).not.toHaveBeenCalled();
        unmount();

        // Al volver, lo de aquí sigue y se pregunta: no se da por bueno el guardado del otro.
        const again = renderHook(() => useBracket(), { wrapper });
        await waitFor(() => expect(again.result.current.hydrationPending).toBe(false));
        expect(askChoice).toHaveBeenCalledTimes(3);
        expect(again.result.current.predictionName).toBe('Mía');
        vi.mocked(askChoice).mockResolvedValue(false);
      });

      it('un borrador de la web anterior no dice sobre qué guardado se hizo: se pregunta', async () => {
        context.topScorer = 'Kane';
        arrange({ extra: { scorer: 'Kane', name: 'Mía' }, edited: AFTER });
        vi.mocked(api.fetchMyPredictions).mockResolvedValue([stored()]);
        const { result } = renderHook(() => useBracket(), { wrapper });
        await waitFor(() => expect(result.current.hydrationPending).toBe(false));
        vi.mocked(api.createPrediction)
          .mockRejectedValueOnce(elsewhere())
          .mockResolvedValue({ chosenAt: NOW } as PredictionSaved);
        await act(() => result.current.generatePredictionData());
        expect(vi.mocked(api.createPrediction).mock.calls[0][0].knownSaves).toEqual([]);
        expect(askChoice).toHaveBeenCalledTimes(1);
      });

      it('lo tocado mientras se rechazaba sigue sin guardar tras seguir con la de aquí', async () => {
        const { result } = await open();
        act(() => result.current.setPredictionName('Mía'));
        vi.mocked(api.createPrediction)
          .mockImplementationOnce(async () => {
            act(() => result.current.setTopScorer('Otro'));
            throw elsewhere();
          })
          .mockResolvedValue({ chosenAt: NOW } as PredictionSaved);
        await act(() => result.current.generatePredictionData());
        expect(api.createPrediction).toHaveBeenCalledTimes(2);
        expect(result.current.hasUnsavedChanges).toBe(true);
      });

      it('un 409 por otro motivo se dice, sin preguntar', async () => {
        const { result } = await open();
        vi.mocked(api.fetchMyPredictions).mockResolvedValue([stored()]);
        vi.mocked(api.createPrediction).mockRejectedValueOnce(new ApiError(409, 'Plazo cerrado'));
        act(() => result.current.setPredictionName('Mía'));
        await act(() => result.current.generatePredictionData());
        expect(askChoice).not.toHaveBeenCalled();
        expect(api.createPrediction).toHaveBeenCalledTimes(1);
        expect(result.current.hasUnsavedChanges).toBe(true);
      });

      it('guardada con el reloj del móvil adelantado, no tapa lo que guarda otro después', async () => {
        const { result, unmount } = await open();
        const savedAt = NOW - 2 * MINUTE;
        act(() => result.current.setPredictionName('Mía'));
        vi.mocked(api.createPrediction).mockResolvedValue({ chosenAt: savedAt } as PredictionSaved);
        await act(() => result.current.generatePredictionData());
        expect(vi.mocked(api.createPrediction).mock.calls[0][0].chosenAt).toBe(NOW);
        expect(readJsonDraft('bracketedited', '10', '7')).toEqual({ saves: [savedAt] });
        unmount();

        const again = renderHook(() => useBracket(), { wrapper });
        await waitFor(() => expect(again.result.current.hydrationPending).toBe(false));
        expect(champion(setBracketState.mock.lastCall ?? [])).toBe('C1');
        expect(askChoice).not.toHaveBeenCalled();
      });

      it('si se pierde la respuesta, el siguiente envío reconoce ese guardado como suyo', async () => {
        const { result } = await open();
        act(() => result.current.setPredictionName('Mía'));
        vi.mocked(api.createPrediction)
          .mockRejectedValueOnce(new ApiError(0, 'Sin conexión'))
          .mockResolvedValue({ chosenAt: NOW + 1 } as PredictionSaved);
        await act(() => result.current.generatePredictionData());
        await act(() => result.current.generatePredictionData());
        const sent = vi.mocked(api.createPrediction).mock.calls.map(([data]) => data);
        expect(sent[1].knownSaves).toEqual([SAVED, sent[0].chosenAt]);
        expect(sent[1].chosenAt).toBeGreaterThan(sent[0].chosenAt!);
        expect(readJsonDraft('bracketedited', '10', '7')).toEqual({ saves: [NOW + 1] });
      });
    });

    it('los terceros que no pasan no se pierden al ir a eliminatorias', async () => {
      const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      vi.mocked(api.fetchMyPredictions).mockResolvedValue([]);
      const { result, rerender } = renderHook(() => useBracket(), { wrapper });
      await waitFor(() => expect(result.current.hydrationPending).toBe(false));
      writeDraft('groups', '10', '7', groupsWith());
      writeDraft('advancing', '10', '7', bestThirds);
      act(() => result.current.handleGroupStageComplete(groupsWith(), bestThirds));
      context = { ...context, bracketState: setBracketState.mock.lastCall?.[0] };
      rerender();
      expect(readJsonDraft('groups', '10', '7')).toEqual(groupsWith());
      scroll.mockRestore();
    });
  });

  it('si no se puede pedir la porra guardada lo dice, y al reintentar la carga', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.fetchMyPredictions).mockRejectedValueOnce(new Error('caído'));
    const { result } = renderHook(() => useBracket(), { wrapper });
    await waitFor(() => expect(result.current.hydrationFailed).toBe(true));

    vi.mocked(api.fetchMyPredictions).mockResolvedValue([prediction(10, 'España')]);
    act(() => result.current.retryHydration());

    await waitFor(() => expect(result.current.hydrationFailed).toBe(false));
    expect(result.current.savedPredictionId).toBe('p10');
    logged.mockRestore();
  });
});
