import { vi } from 'vitest';
import type * as leagueData from '../../context/leagueData';

/** Lo que leen las pantallas de la sesión, la liga activa y sus datos, en un solo objeto. */
export type AppState = ReturnType<typeof leagueData.useSession> &
  ReturnType<typeof leagueData.usePredictionViewer> &
  ReturnType<typeof leagueData.useActiveLeague> &
  ReturnType<typeof leagueData.useLeagueMatches> &
  ReturnType<typeof leagueData.useMatchRadar> &
  ReturnType<typeof leagueData.useLeagueRanking> & { fetchData: () => Promise<unknown> };

/**
 * Estado que ven los componentes de un test. Se usa con
 * `vi.mock('…/context/leagueData', () => import('…/context/leagueDataMock'))`.
 */
export const appState = vi.fn<() => AppState>(() => ({}) as AppState);

export const useSession = () => appState();
export const usePredictionViewer = () => appState();
export const useActiveLeague = () => appState();
export const useLeagueMatches = () => appState();
export const useMatchRadar = () => appState();
export const useLeagueRanking = () => appState();
export const useRefreshLeague = () => appState().fetchData;
export const useTournamentData = vi.fn<() => ReturnType<typeof leagueData.useTournamentData>>(
  () => ({ groupOdds: {}, groupStandings: {} }) as never,
);
