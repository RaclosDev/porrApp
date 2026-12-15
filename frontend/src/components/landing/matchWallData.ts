import type { Match } from '../../types/api';
import { smallTeamLogo } from '../../utils/teamLogo';
import { displayRoundLabel } from '../../utils/matchday';
import SNAPSHOT from './matchWallSnapshot.json';

/**
 * Datos del muro de partidos: una fila por competición con su ronda entera (la que se juega, la que
 * empieza esta semana o la última jugada). La primera pantalla sale con una foto guardada
 * (matchWallSnapshot.json) y en el navegador se cambia por la del momento (/api/matches/showcase,
 * público y en caché en el servidor). La portada lleva cuatro competiciones; cada página de contenido
 * pone la suya arriba.
 */

type WallMatch = Pick<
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
> & { fight?: { order: number } | null };

type WallState = 'final' | 'live' | 'open';

export interface WallCard {
  id: number;
  label: string;
  round: string;
  state: WallState;
  clock: string | null;
  when: string;
  fight: boolean;
  /** Se elige 1, X o 2: solo en el fútbol. */
  signs: boolean;
  home: { name: string; logo: string | null; score: string };
  away: { name: string; logo: string | null; score: string };
}

export interface WallRow {
  key: WallKey;
  cards: WallCard[];
}

/** Competiciones que pueden salir en un muro, con su nombre en la tarjeta y en la nota. */
const COMPETITIONS = {
  laliga: { id: 4, label: 'LaLiga', name: 'LaLiga', kind: 'football' },
  premier: { id: 6, label: 'Premier', name: 'la Premier', kind: 'football' },
  ufc: { id: 47, label: 'UFC', name: 'la UFC', kind: 'fight' },
  champions: { id: 5, label: 'Champions', name: 'la Champions', kind: 'football' },
  copa: { id: 10, label: 'Copa', name: 'la Copa del Rey', kind: 'football' },
  nba: { id: 53, label: 'NBA', name: 'la NBA', kind: 'other' },
  nfl: { id: 20, label: 'NFL', name: 'la NFL', kind: 'other' },
} as const;

export type WallKey = keyof typeof COMPETITIONS;

/** Las cuatro filas de la portada, de arriba abajo. */
const HOME_WALL: WallKey[] = ['laliga', 'premier', 'ufc', 'champions'];
/** Filas que se ven en el ordenador; el móvil, más alto que ancho, lleva una más. */
export const DESKTOP_ROWS = HOME_WALL.length;
/** La quinta fila del móvil: otro deporte, el primero de estos que no esté ya. */
const MOBILE_EXTRA: WallKey[] = ['nba', 'nfl'];

/** Filas del muro: la competición de la página arriba, debajo las de la portada que falten y, al final, la del móvil. */
export function wallKeys(lead?: WallKey): WallKey[] {
  const rows = lead
    ? [lead, ...HOME_WALL.filter((key) => key !== lead)].slice(0, DESKTOP_ROWS)
    : HOME_WALL;
  const extra = MOBILE_EXTRA.find((key) => !rows.includes(key));
  return extra ? [...rows, extra] : rows;
}

/** «Partidos reales de la NBA, LaLiga, la Premier y la UFC». */
export function wallNote(keys: WallKey[]): string {
  const names = keys.map((key) => COMPETITIONS[key].name);
  return `Partidos reales de ${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

/** Lado pedido a ESPN: el escudo del muro (círculo de 22 px) y la cara del luchador (22 px al 160 %). */
const CREST_PX = 64;
const FACE_PX = 96;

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

/** «Jornada 16» → «J16»; «Semana 8» → «S8»; «UFC 335: Oliveira vs. Lopes» → «UFC 335»; «r32» → «Dieciseisavos». */
export function shortRound(round: string): string {
  const numbered = /^(Jornada|Semana)\s+(\d+)/i.exec(round);
  if (numbered) return `${numbered[1][0].toUpperCase()}${numbered[2]}`;
  return displayRoundLabel(round.split(':')[0].trim());
}

function stateOf(match: WallMatch): WallState {
  if (match.finished || match.status === 'FINISHED') return 'final';
  if (match.status === 'SCHEDULED') return 'open';
  return 'live';
}

const score = (value: number | null) => (value === null ? '–' : String(value));

/**
 * Las peleas van en el orden del cartel, de los preliminares a la estelar, que cierra la fila; los
 * partidos, por fecha.
 */
function billing(a: WallMatch, b: WallMatch): number {
  const byDate = Date.parse(a.date ?? '') - Date.parse(b.date ?? '');
  if (a.fight && b.fight) return b.fight.order - a.fight.order || byDate;
  return byDate;
}

export function toCards(key: WallKey, matches: WallMatch[]): WallCard[] {
  const { label, kind } = COMPETITIONS[key];
  return matches
    .filter((m) => !SKIPPED.has(m.status))
    .sort(billing)
    .map((m) => ({
      id: m.id,
      label,
      round: shortRound(m.round),
      state: stateOf(m),
      clock: m.displayClock,
      when: formatWhen(m.date),
      fight: kind === 'fight',
      signs: kind === 'football',
      // Los de ESPN llegan a 500 px y el muro de la portada pide decenas: el escudo se pinta en un
      // círculo de 22 px (64 px cubren una pantalla 3x) y la cara de luchador, ampliada al 160 %, pide 96.
      home: {
        name: m.home,
        logo:
          m.homeTeamLogo && smallTeamLogo(m.homeTeamLogo, kind === 'fight' ? FACE_PX : CREST_PX),
        score: score(m.homeScore),
      },
      away: {
        name: m.away,
        logo:
          m.awayTeamLogo && smallTeamLogo(m.awayTeamLogo, kind === 'fight' ? FACE_PX : CREST_PX),
        score: score(m.awayScore),
      },
    }));
}

/** Las filas de la foto guardada, para la primera pantalla y por si la API no responde. */
export function snapshotRows(keys: WallKey[] = wallKeys()): WallRow[] {
  const snapshot = SNAPSHOT as Record<string, WallMatch[]>;
  return keys.map((key) => ({ key, cards: toCards(key, snapshot[key] ?? []) }));
}

/** Pide la ronda de cada competición; la fila que falle o venga casi vacía se queda como estaba. */
export async function fetchRows(current: WallRow[]): Promise<WallRow[]> {
  const results = await Promise.allSettled(
    current.map(async ({ key }) => {
      const response = await fetch(`/api/matches/showcase?competitionId=${COMPETITIONS[key].id}`);
      if (!response.ok) throw new Error(String(response.status));
      return toCards(key, (await response.json()) as WallMatch[]);
    }),
  );
  return current.map((row, index) => {
    const result = results[index];
    return result.status === 'fulfilled' && result.value.length >= 3
      ? { ...row, cards: result.value }
      : row;
  });
}
