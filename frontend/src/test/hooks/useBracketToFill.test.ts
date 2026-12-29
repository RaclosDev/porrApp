import { appState } from '../context/leagueDataMock';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useBracketToFill } from '../../hooks/useBracketToFill';

const state = vi.hoisted(() => ({
  late: false,
  configured: true,
  prediction: undefined as object | undefined,
  rounds: [] as object[],
  locked: [] as string[],
}));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../hooks/useCustomLock', async (original) => ({
  ...(await original<object>()),
  useLateEntryClosed: () => state.late,
  useCustomLock: () => ({
    configured: state.configured,
    state: { knockoutRounds: state.rounds, lockedPicks: [[state.locked.includes('0-0')]] },
    pickLocked: (round: number, tie: number) => state.locked.includes(`${round}-${tie}`),
  }),
}));
vi.mock('../../hooks/useLeaguePredictions', () => ({
  useMyLeaguePrediction: () => state.prediction,
  useMyPredictionLoad: () => ({ loading: false, failed: false }),
}));

const offered = (over: object = {}) => {
  appState.mockImplementation(
    () =>
      ({
        isAuthenticated: true,
        leagueKind: 'customBracket',
        activeGroupIsLocked: false,
        loading: false,
        allGames: [{ round: 'sf', finished: false }],
        ...over,
      }) as never,
  );
  return renderHook(() => useBracketToFill()).result.current;
};

beforeEach(() =>
  Object.assign(state, {
    late: false,
    configured: true,
    prediction: undefined,
    rounds: [],
    locked: [],
  }),
);

it('se ofrece en un cuadro abierto y sin rellenar', () => {
  expect(offered()).toBe(true);
  // Una predicción que solo tiene goleador no lleva cuadro.
  state.prediction = { data: null };
  expect(offered()).toBe(true);
});

it('no se ofrece mientras el cierre no tenga fecha: no se podría guardar', () => {
  state.configured = false;
  expect(offered()).toBe(false);
});

it('con solo los grupos guardados se ofrece al crearse los cruces y hasta que empieza el primero', () => {
  state.prediction = { data: { groups: { A: ['X', 'Y'] }, customRounds: [] } };
  state.late = true;
  const full = { activeGroupPoolFormat: 'FULL_BRACKET' };
  const ties = { ...full, allGames: [{ round: 'bracket-1', finished: false, away_team_id: 2 }] };
  expect(offered({ ...full, allGames: [{ round: 'group', finished: false }] })).toBe(false);
  expect(offered(ties)).toBe(true);
  // Hecho cuando solo había un cruce: al añadir los demás vuelve a faltar.
  state.prediction = { data: { customRounds: [['X', null], [null]] } };
  expect(offered(ties)).toBe(true);
  state.locked = ['0-0'];
  expect(offered(ties)).toBe(false);
});

it('solo eliminatorias: al añadir cruces a una porra hecha, se ofrece completarla', () => {
  const league = {
    activeGroupPoolFormat: 'KNOCKOUTS_ONLY',
    allGames: [{ round: 'bracket-1', finished: false, away_team_id: 2 }],
  };
  state.prediction = { data: { customRounds: [['X']] } };
  expect(offered(league)).toBe(false);
  state.prediction = { data: { customRounds: [['X', null], [null]] } };
  expect(offered(league)).toBe(true);
  state.locked = ['0-0'];
  expect(offered(league)).toBe(false);
});

it('no se ofrece si ya está hecha, si está cerrada o si no hay cruces por jugar', () => {
  expect(offered({ activeGroupIsLocked: true })).toBe(false);
  expect(offered({ allGames: [] })).toBe(false);
  const bye = { round: 'bracket-1', finished: false, away_team_id: null };
  expect(offered({ allGames: [bye] })).toBe(false);
  expect(offered({ allGames: [{ round: 'final', finished: true }] })).toBe(false);
  expect(offered({ leagueKind: 'matchday' })).toBe(false);
  state.late = true;
  expect(offered()).toBe(false);
  state.late = false;
  state.prediction = { data: {} };
  expect(offered()).toBe(false);
});

it('antes del sorteo de unas eliminatorias no hay nada que rellenar', () => {
  const league = { round: 'Jornada 6', finished: false };
  expect(offered({ leagueKind: 'knockoutDraw', allGames: [league] })).toBe(false);
  expect(
    offered({ leagueKind: 'knockoutDraw', allGames: [league, { round: 'r16', finished: false }] }),
  ).toBe(true);
});

it('en unas eliminatorias sorteadas se sigue ofreciendo mientras quede un cruce abierto sin elegir', () => {
  const draw = { leagueKind: 'knockoutDraw', allGames: [{ round: 'r16', finished: false }] };
  const tie = (home: string | null, away: string | null, winner: string | null = null) => ({
    home,
    away,
    winner,
  });
  state.rounds = [{ round: 'r16', drawn: true, ties: [tie('A', 'B'), tie('C', 'D')] }];
  state.prediction = { data: { customRounds: [['A', null]] } };
  expect(offered(draw)).toBe(true);
  // Ya cerrado, no hay nada que hacer.
  state.locked = ['0-1'];
  expect(offered(draw)).toBe(false);
  state.locked = [];
  state.prediction = { data: { customRounds: [['A', 'D']] } };
  expect(offered(draw)).toBe(false);
  // La ronda siguiente cuenta cuando está sorteada entera.
  state.rounds.push({ round: 'qf', drawn: false, ties: [tie('A', null), tie('B', 'C')] });
  expect(offered(draw)).toBe(false);
  state.rounds[1] = { round: 'qf', drawn: true, ties: [tie('A', 'D')] };
  expect(offered(draw)).toBe(true);
});

it('Mundial: guardada a medias vuelve a ofrecerse mientras quede plazo y torneo', () => {
  const league = { leagueKind: 'groupStage' };
  const full = { r32: [['A', 'B']], final: ['A', 'C'], champion: 'A' };
  state.prediction = { data: full };
  expect(offered(league)).toBe(false);
  state.prediction = { data: { ...full, final: [null, 'C'], champion: null } };
  expect(offered(league)).toBe(true);
  expect(offered({ ...league, activeGroupIsLocked: true })).toBe(false);
  expect(offered({ ...league, allGames: [{ round: 'final', finished: true }] })).toBe(false);
});
