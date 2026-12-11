import type { Match, MatchRadar } from '../../types/api';
import SNAPSHOT from './matchWallSnapshot.json';

/**
 * Datos del muro de la portada: una fila por competición con su ronda en juego. La primera pantalla
 * sale con una foto del radar (matchWallSnapshot.json) y en el navegador se cambia por el radar del
 * momento (/api/matches/radar, público y en caché en el servidor).
 */

type RadarMatch = Pick<
  Match,
  | 'id'
  | 'home'
  | 'away'
  | 'homeTeamLogo'
  | 'awayTeamLogo'
  | 'homeScore'
  | 'awayScore'
  | 'date'
  | 'round'
  | 'status'
  | 'finished'
  | 'displayClock'
>;
type Radar = Record<keyof MatchRadar, RadarMatch[]>;

export type WallState = 'final' | 'live' | 'open';

export interface WallCard {
  id: number;
  label: string;
  round: string;
  state: WallState;
  clock: string | null;
  when: string;
  fight: boolean;
  home: { name: string; logo: string | null; score: string };
  away: { name: string; logo: string | null; score: string };
}

export interface WallRow {
  key: string;
  cards: WallCard[];
}

export const WALL_COMPETITIONS = [
  { key: 'laliga', id: 4, label: 'LaLiga' },
  { key: 'premier', id: 6, label: 'Premier' },
  { key: 'ufc', id: 47, label: 'UFC' },
  { key: 'champions', id: 5, label: 'Champions' },
] as const;

const DAY_MS = 24 * 3600 * 1000;
/** Una ronda que empieza dentro de esta ventana ya es «la de ahora»; si no, se enseña la última jugada. */
const UPCOMING_WINDOW_MS = 7 * DAY_MS;
const SKIPPED = new Set(['CANCELLED', 'POSTPONED']);

const DATE_FORMAT = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** «sáb 13 dic · 21:00», en hora de España. */
export function formatWhen(iso: string | null): string {
  if (!iso) return '';
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    DATE_FORMAT.formatToParts(time).find((p) => p.type === type)?.value ?? '';
  const weekday = part('weekday').replace('.', '');
  const month = part('month').replace('.', '');
  return `${weekday} ${part('day')} ${month} · ${part('hour')}:${part('minute')}`;
}

/** «Jornada 16» → «J16»; «UFC 335: Oliveira vs. Lopes» → «UFC 335». */
export function shortRound(round: string): string {
  const jornada = /^Jornada\s+(\d+)/i.exec(round);
  if (jornada) return `J${jornada[1]}`;
  return round.split(':')[0].trim();
}

function stateOf(match: RadarMatch): WallState {
  if (match.finished || match.status === 'FINISHED') return 'final';
  if (match.status === 'SCHEDULED') return 'open';
  return 'live';
}

/** La ronda que toca enseñar: la que se juega, la que empieza esta semana o la última jugada. */
export function currentRound(radar: Radar, now: number): RadarMatch[] {
  const ok = (m: RadarMatch) => !SKIPPED.has(m.status);
  const live = radar.live.filter(ok);
  const last = radar.last.filter(ok);
  const next = radar.next.filter(ok);
  const soon = next.find((m) => m.date && Date.parse(m.date) - now < UPCOMING_WINDOW_MS);
  const round = live[0]?.round ?? soon?.round ?? last[0]?.round ?? next[0]?.round;
  if (!round) return [];
  const seen = new Set<number>();
  return [...last, ...live, ...next]
    .filter((m) => m.round === round && !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => Date.parse(a.date ?? '') - Date.parse(b.date ?? ''));
}

const score = (value: number | null) => (value === null ? '–' : String(value));

export function toCards(label: string, radar: Radar, now: number): WallCard[] {
  return currentRound(radar, now).map((m) => ({
    id: m.id,
    label,
    round: shortRound(m.round),
    state: stateOf(m),
    clock: m.displayClock,
    when: formatWhen(m.date),
    fight: label === 'UFC',
    home: { name: m.home, logo: m.homeTeamLogo, score: score(m.homeScore) },
    away: { name: m.away, logo: m.awayTeamLogo, score: score(m.awayScore) },
  }));
}

/** Las filas de la foto guardada, para la primera pantalla y por si la API no responde. */
export function snapshotRows(now: number): WallRow[] {
  const snapshot = SNAPSHOT as Record<string, Radar>;
  return WALL_COMPETITIONS.map(({ key, label }) => ({
    key,
    cards: toCards(label, snapshot[key], now),
  }));
}

/** Pide el radar de cada competición; la fila que falle o venga casi vacía se queda como estaba. */
export async function fetchRows(current: WallRow[], now: number): Promise<WallRow[]> {
  const results = await Promise.allSettled(
    WALL_COMPETITIONS.map(async ({ id, label }) => {
      const response = await fetch(`/api/matches/radar?competitionId=${id}`);
      if (!response.ok) throw new Error(String(response.status));
      return toCards(label, (await response.json()) as Radar, now);
    }),
  );
  return current.map((row, index) => {
    const result = results[index];
    return result.status === 'fulfilled' && result.value.length >= 3
      ? { ...row, cards: result.value }
      : row;
  });
}
