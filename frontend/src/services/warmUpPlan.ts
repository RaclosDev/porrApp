import { DEMO, EMBED } from '../demo/mode';
import { pokerRoutes } from '../components/poker/pokerRoutes';
import {
  readLeagueHint,
  readLeagueNeeds,
  type LeagueHint,
  type LeagueNeeds,
} from './leagueKindHint';
import { hasStoredSession } from './sessionHint';
import { safeLocal } from './safeStorage';

/** Pantallas que solo existen en una clase de liga (y el inicio, que enseña una u otra según la clase). */
type WarmUpScreen =
  | 'pokerTable'
  | 'pokerHistory'
  | 'pokerStatistics'
  | 'pokerHallOfFame'
  | 'boardMatch'
  | 'boardHistory'
  | 'boardLeague'
  | 'boardTournament'
  | 'boardRanking'
  | 'home'
  /** Una liga de predicciones: inicio, ranking o jornadas. */
  | 'league';

/** Las que tienen un trozo de código propio que adelantar aquí. */
export type WarmUpPage = Exclude<WarmUpScreen, 'home' | 'league'>;

/** Pantallas de una liga de predicciones que esperan a su ranking o a sus partidos. */
const LEAGUE_PATHS = new Set(['/', '/ranking', '/jornadas']);

const SCREEN_OF_PATH: Record<string, WarmUpPage> = {
  [pokerRoutes.table.to]: 'pokerTable',
  [pokerRoutes.history.to]: 'pokerHistory',
  [pokerRoutes.statistics.to]: 'pokerStatistics',
  [pokerRoutes.hallOfFame.to]: 'pokerHallOfFame',
  '/partida': 'boardMatch',
  '/historico': 'boardHistory',
  '/liga-juegos': 'boardLeague',
  '/torneo': 'boardTournament',
};

/** La clase de liga para la que existe cada pantalla. */
const KIND_OF_SCREEN: Record<WarmUpPage, Exclude<LeagueHint, 'other'>> = {
  pokerTable: 'poker',
  pokerHistory: 'poker',
  pokerStatistics: 'poker',
  pokerHallOfFame: 'poker',
  boardMatch: 'scoreboard',
  boardHistory: 'scoreboard',
  boardLeague: 'scoreboard',
  boardTournament: 'scoreboard',
  boardRanking: 'scoreboard',
};

export interface WarmUpPlan {
  screen: WarmUpScreen;
  /** La liga activa de este dispositivo (la misma que pedirán las demás consultas del arranque). */
  groupId: string;
  /** La pista guardada de esa liga: de qué clase era la última vez. */
  hint: LeagueHint;
  /** Qué pide la liga, en una de predicciones. */
  needs?: LeagueNeeds;
  /** Si la pantalla enseña los partidos de la competición. */
  matches?: boolean;
  search: string;
  /** Descargar el trozo de la pantalla. */
  loadChunk: boolean;
  /** Pedir los datos que la pantalla pide al abrirse. */
  prefetch: boolean;
}

/**
 * Qué conviene empezar a pedir al arrancar, o `null` si nada. Es lo único que mira el arranque
 * (barato, sin cargar nada): solo si hay algo que hacer se descarga `screenWarmup`.
 *
 * - El código de una pantalla de póker o de juegos se descarga en cuanto la dirección lo delata (es
 *   solo código: no trae datos de nadie), salvo que la pista guardada diga que la liga es de otra clase.
 * - Sus datos solo se piden si la pista dice que la liga activa es de esa clase. Es la misma consulta
 *   que usa la pantalla, con sesión: el servidor decide si hay acceso, y si la pista falla la respuesta
 *   no se enseña, porque la pantalla la decide la liga real (`LeagueOnly`).
 */
export function planWarmUp(location: { pathname: string; search: string }): WarmUpPlan | null {
  if (DEMO || EMBED || !hasStoredSession()) return null;
  try {
    if (safeLocal.getItem('isDemoMode') === 'true') return null;
    // Con `?group=` la pantalla cambia de liga al abrirse: la guardada no es la que se va a ver.
    if (new URLSearchParams(location.search).has('group')) return null;
    const groupId = safeLocal.getItem('activeGroupId');
    if (!groupId) return null;
    const hint = readLeagueHint(groupId);

    const screen = SCREEN_OF_PATH[location.pathname];
    if (screen) {
      const kind = KIND_OF_SCREEN[screen];
      if (hint !== null && hint !== kind) return null;
      return {
        screen,
        groupId,
        hint: kind,
        search: location.search,
        loadChunk: true,
        prefetch: hint === kind,
      };
    }
    if (location.pathname === '/' && (hint === 'poker' || hint === 'scoreboard')) {
      return {
        screen: 'home',
        groupId,
        hint,
        search: location.search,
        loadChunk: false,
        prefetch: true,
      };
    }
    // El ranking es de todas las ligas: solo si es de juegos hay otro trozo que descargar.
    if (location.pathname === '/ranking' && hint === 'scoreboard') {
      return {
        screen: 'boardRanking',
        groupId,
        hint,
        search: location.search,
        loadChunk: true,
        prefetch: true,
      };
    }
    const needs = LEAGUE_PATHS.has(location.pathname) ? readLeagueNeeds(groupId) : null;
    if (needs) {
      return {
        screen: 'league',
        groupId,
        hint: 'other',
        needs,
        matches: location.pathname === '/',
        search: location.search,
        loadChunk: false,
        prefetch: true,
      };
    }
  } catch {
    /* es solo una ayuda: sin ella la pantalla pide lo suyo al abrirse */
  }
  return null;
}
