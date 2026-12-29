import type { CustomLockMode } from '../../../services/api';
import type { SeasonPhase } from '../../../types/api';

export interface LockModeOption {
  value: CustomLockMode;
  label: string;
  hint: string;
}

/** Ligas de cuadro. Por rondas y por partidos solo existen al pronosticar cruce a cruce. */
export const BRACKET_LOCK_MODES: LockModeOption[] = [
  {
    value: 'FIXED_DATE',
    label: 'En una fecha fija',
    hint: 'Todo se cierra a la vez en la fecha que elijas.',
  },
  {
    value: 'FIRST_MATCH',
    label: 'Al empezar el primer partido',
    hint: 'Todo se cierra a la vez con el primer partido.',
  },
  {
    value: 'PER_ROUND',
    label: 'Por rondas',
    hint: 'Cada grupo y cada ronda se cierran al empezar su primer partido.',
  },
  {
    value: 'PER_MATCH',
    label: 'Por partidos',
    hint: 'Cada cruce se cierra al empezar; cada grupo, con su primer partido.',
  },
];

/** Un partido jugado más de una semana antes que el grueso de su jornada se cierra solo, sin arrastrarla. */
const EARLY_MATCHES = '; los adelantados más de una semana, al empezar';

/** Ligas por jornadas: cada partido se pronostica por separado. */
const MATCHDAY_LOCK_MODES: LockModeOption[] = [
  {
    value: 'PER_MATCH',
    label: 'Cada partido',
    hint: 'Cada partido se cierra al empezar.',
  },
  {
    value: 'PER_DAY',
    label: 'Por días',
    hint: 'Los partidos de cada día se cierran con el primero del día.',
  },
  {
    value: 'PER_ROUND',
    label: 'Por jornadas',
    hint: `Toda la jornada se cierra con su primer partido${EARLY_MATCHES}.`,
  },
];

/**
 * Ligas que juntan partidos de varias competiciones: su jornada es la semana, de lunes a domingo, y se
 * cierra con su primer partido sea de la competición que sea.
 */
const MULTI_COMPETITION_LOCK_MODES: LockModeOption[] = MATCHDAY_LOCK_MODES.map((item) =>
  item.value === 'PER_ROUND'
    ? {
        ...item,
        label: 'Por semanas',
        hint: 'Toda la semana, de lunes a domingo, se cierra con su primer partido.',
      }
    : item,
);

/**
 * Ligas de la UFC. ESPN da la hora de cada bloque de la cartelera (preliminares y estelar), no la de
 * cada pelea: por defecto se cierra toda la velada al empezar, igual para todos.
 */
export const FIGHT_NIGHT_LOCK_MODES: LockModeOption[] = [
  {
    value: 'PER_ROUND',
    label: 'Al empezar la velada',
    hint: 'Todas las peleas se cierran al empezar los preliminares.',
  },
  {
    value: 'PER_MATCH',
    label: 'Por bloques',
    hint: 'Cada pelea se cierra al empezar su bloque: preliminares o estelar.',
  },
];

/** Temporada regular de la NBA: sus jornadas son las semanas oficiales, de lunes a domingo. */
const NBA_WEEK_LOCK_MODES: LockModeOption[] = MATCHDAY_LOCK_MODES.map((item) =>
  item.value === 'PER_ROUND'
    ? {
        ...item,
        label: 'Por semanas',
        hint: 'Toda la semana, de lunes a domingo, se cierra con su primer partido.',
      }
    : item,
);

/** NFL: la jornada es la semana de la liga, del jueves al lunes, con el número que le da la NFL. */
const NFL_WEEK_LOCK_MODES: LockModeOption[] = MATCHDAY_LOCK_MODES.map((item) =>
  item.value === 'PER_ROUND'
    ? {
        ...item,
        label: 'Por semanas',
        hint: 'Toda la semana, de jueves a lunes, se cierra con su primer partido.',
      }
    : item,
);

/** Competición propia: no hay más jornadas que las fechas de sus partidos. */
const CUSTOM_LOCK_MODES: LockModeOption[] = MATCHDAY_LOCK_MODES.map((item) =>
  item.value === 'PER_ROUND'
    ? { ...item, hint: 'Cada fecha es una jornada: cierra igual que por días.' }
    : item,
);

/**
 * Cierres de una liga por jornadas: con varias competiciones, la jornada es la semana de lunes a
 * domingo; en la NFL, la semana de la liga, y en la temporada regular de la NBA, su semana oficial.
 */
export const matchdayLockModes = (
  multiCompetition: boolean,
  competitionExternalId?: string | null,
  custom = false,
) =>
  custom
    ? CUSTOM_LOCK_MODES
    : multiCompetition
      ? MULTI_COMPETITION_LOCK_MODES
      : competitionExternalId === 'nfl'
        ? NFL_WEEK_LOCK_MODES
        : competitionExternalId === 'nba.regular'
          ? NBA_WEEK_LOCK_MODES
          : MATCHDAY_LOCK_MODES;

/** Los modos que solo aceptan cerrar todo a la vez, sin rondas ni partidos. */
/** Eliminatorias sorteadas ronda a ronda: las rondas siguientes aún no tienen cruces, no se cierra todo a la vez. */
export const DRAWN_KNOCKOUT_LOCK_MODES: LockModeOption[] = [
  {
    value: 'PER_ROUND',
    label: 'Por rondas',
    hint: 'Cada ronda se abre tras su sorteo y se cierra al empezar su primer partido.',
  },
  {
    value: 'PER_MATCH',
    label: 'Por eliminatorias',
    hint: 'Cada eliminatoria se cierra al empezar su partido de ida.',
  },
];

/** Playoffs de la NBA: cada serie se abre al conocerse sus dos equipos y se cierra al empezar. */
export const SERIES_LOCK_MODES: LockModeOption[] = [
  {
    value: 'PER_MATCH',
    label: 'Por series',
    hint: 'Cada serie se cierra al empezar su primer partido.',
  },
  {
    value: 'PER_ROUND',
    label: 'Por rondas',
    hint: 'Todas las series de una ronda se cierran al empezar la primera.',
  },
];

/** «Cada jornada y cada ronda se cierran con su primer partido.», según las fases que juega la liga. */
export function seasonLockText(
  phases: readonly SeasonPhase[],
  mode: string | null | undefined,
): string {
  const matchdays = phases.includes('MATCHDAYS');
  const knockouts = phases.includes('KNOCKOUTS');
  if (!matchdays && !knockouts) return 'Se cierra al empezar la competición.';
  const perMatch = mode === 'PER_MATCH';
  const text = perMatch
    ? `Cada ${matchdays ? 'partido' : 'cruce'} se cierra al empezar`
    : matchdays && knockouts
      ? 'Cada jornada y cada ronda se cierran con su primer partido'
      : `Cada ${matchdays ? 'jornada' : 'ronda'} se cierra con su primer partido`;
  // Con jornadas enteras, las zonas se cierran a la vez que la primera: no hace falta decirlo.
  const zones = phases.includes('STANDINGS') && (perMatch || !matchdays);
  const early = matchdays && !perMatch ? EARLY_MATCHES : '';
  return `${text}${early}${zones ? '; la clasificación, al empezar la competición' : ''}.`;
}

/** Temporada completa: jornadas y eliminatorias por rondas o por partidos. Con solo las zonas no hay qué elegir. */
export const seasonLockModes = (phases: readonly SeasonPhase[]): LockModeOption[] =>
  phases.some((phase) => phase !== 'STANDINGS')
    ? [
        {
          value: 'PER_ROUND',
          label: phases.includes('MATCHDAYS') ? 'Por jornadas y rondas' : 'Por rondas',
          hint: seasonLockText(phases, 'PER_ROUND'),
        },
        {
          value: 'PER_MATCH',
          label: 'Por partidos',
          hint: seasonLockText(phases, 'PER_MATCH'),
        },
      ]
    : [];

export const SINGLE_LOCK_MODES = BRACKET_LOCK_MODES.filter(
  (item) => item.value === 'FIXED_DATE' || item.value === 'FIRST_MATCH',
);

export type LockUnit = 'minutes' | 'hours' | 'days';
export const LOCK_UNIT_MINUTES: Record<LockUnit, number> = { minutes: 1, hours: 60, days: 1440 };
/** Opciones del desplegable de unidad del margen de cierre. */
export const LOCK_UNIT_ITEMS: { value: LockUnit; label: string }[] = [
  { value: 'minutes', label: 'minutos' },
  { value: 'hours', label: 'horas' },
  { value: 'days', label: 'días' },
];

/** Margen máximo antes del partido que admite el servidor: 30 días. */
export const MAX_LOCK_OFFSET_MINUTES = 30 * 1440;

export function splitLockOffset(minutes: number): { amount: number; unit: LockUnit } {
  if (minutes > 0 && minutes % 1440 === 0) return { amount: minutes / 1440, unit: 'days' };
  if (minutes > 0 && minutes % 60 === 0) return { amount: minutes / 60, unit: 'hours' };
  return { amount: minutes, unit: 'minutes' };
}

/** «2 horas antes», «1 día antes» o vacío sin margen. */
export function describeLockOffset(offsetMinutes: number): string {
  if (!offsetMinutes) return '';
  const { amount, unit } = splitLockOffset(offsetMinutes);
  const unitLabel = {
    minutes: 'min',
    hours: amount === 1 ? 'hora' : 'horas',
    days: amount === 1 ? 'día' : 'días',
  }[unit];
  return `${amount} ${unitLabel} antes`;
}
