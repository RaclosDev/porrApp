import { appState } from '../context/leagueDataMock';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useBracketToFill } from '../../hooks/useBracketToFill';

const state = vi.hoisted(() => ({
  late: false,
  prediction: undefined as object | undefined,
}));
vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../hooks/useCustomLock', () => ({ useLateEntryClosed: () => state.late }));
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

beforeEach(() => Object.assign(state, { late: false, prediction: undefined }));

it('se ofrece en un cuadro abierto y sin rellenar', () => {
  expect(offered()).toBe(true);
  // Una predicción que solo tiene goleador no lleva cuadro.
  state.prediction = { data: null };
  expect(offered()).toBe(true);
});

it('no se ofrece si ya está hecha, si está cerrada o si no hay cruces por jugar', () => {
  expect(offered({ activeGroupIsLocked: true })).toBe(false);
  expect(offered({ allGames: [] })).toBe(false);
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
