import type {
  BlindLevel,
  PokerExtra,
  PokerPlace,
  PokerSession,
  PokerSettings,
} from '../../../services/endpoints/poker';
import { isoDay } from '../../../utils/format';
import { buyUntil, euros, playLevelNumber, shortDate, withBreakAfterCutoff } from '../pokerFormat';

/** Niveles que admite un torneo, descansos incluidos. */
export const MAX_LEVELS = 30;

/** Cuándo y dónde se juega, tal como se escribe en el formulario. */
export interface Schedule {
  day: string;
  hour: string;
  placeName: string;
  placeAddress: string;
}

/** Lo que se puede cambiar de un torneo en el formulario. */
export type TournamentFormat = Pick<PokerSession, 'date' | 'settings' | 'place' | 'time'>;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export const sameFormat = (a: TournamentFormat, b: TournamentFormat) =>
  same([a.date, a.settings, a.place, a.time], [b.date, b.settings, b.place, b.time]);

/** Junta dos cambios sobre los mismos datos: lo que yo no he tocado queda como lo dejó la otra persona. */
export function mergeChanges<T extends object>(base: T, mine: T, theirs: T): T {
  const merged = { ...theirs };
  for (const key of Object.keys(mine) as (keyof T)[]) {
    if (!same(mine[key], base[key])) merged[key] = mine[key];
  }
  return merged;
}

export const scheduleOf = ({ date, time, place }: TournamentFormat): Schedule => ({
  day: date,
  hour: time ?? '',
  placeName: place?.name ?? '',
  placeAddress: place?.address ?? '',
});

/** Un torneo nuevo no hereda el dinero cambiado a mano en el anterior: vuelve a ir según entradas. */
export const newFormat = (settings: PokerSettings): PokerSettings => ({
  ...settings,
  prizeAmounts: null,
  ...(settings.pointsByEntries && { prizesByEntries: true, pointsByEntries: null }),
});

/** Nivel en el formulario; `addedFor`, el descanso que puso él solo tras el corte de ese extra. No se envía. */
type DraftLevel = BlindLevel & { addedFor?: 'rebuy' | 'addOn' };

/** Deja un descanso tras el corte y apunta que no lo puso la persona, para quitarlo si el corte se mueve. */
function withOwnBreak(settings: PokerSettings, key: 'rebuy' | 'addOn'): PokerSettings {
  const next = withBreakAfterCutoff(settings, key);
  if (next === settings) return settings;
  const added = settings[key]?.throughLevel;
  const levels: DraftLevel[] = next.levels.map((level, index) =>
    index === added ? { ...level, addedFor: key } : level,
  );
  return { ...next, levels };
}

/** Ajustes de partida del formulario, con el descanso tras cada corte de compra. */
export const draftFrom = (settings: PokerSettings) =>
  withOwnBreak(withOwnBreak(settings, 'rebuy'), 'addOn');

/** Un nivel cambiado a mano: si era un descanso puesto solo, desde ahora es de la persona. */
export function editedLevel(level: DraftLevel, changes: Partial<BlindLevel>): BlindLevel {
  const { minutes, small, big, ante } = { ...level, ...changes };
  return { minutes, small, big, ante };
}

/**
 * Lo que se guarda del formulario: lo que un interruptor deja oculto no va, aunque se escribiera antes de
 * apagarlo. El reparto oculto vuelve al de `shares`, el que traía el torneo, porque el servidor siempre pide uno.
 */
export function settingsToSave(
  draft: PokerSettings,
  {
    anteEnabled,
    showPoints,
    playing,
    shares,
  }: { anteEnabled: boolean; showPoints: boolean; playing: boolean; shares: number[] },
): PokerSettings {
  const byEntries = Boolean(draft.prizesByEntries);
  const hidesPoints = !showPoints || byEntries || draft.pointsByEntries;
  return {
    ...draft,
    prizeShares: byEntries ? shares : draft.prizeShares,
    // Aquí el reparto va por porcentajes; las cantidades fijas solo se fijan en juego y no deben
    // heredarse del torneo anterior, cuyo bote era otro. En juego se conservan.
    prizeAmounts: playing && !byEntries ? draft.prizeAmounts : null,
    prizePoints: hidesPoints ? draft.prizePoints && null : draft.prizePoints,
    pointsByEntries: byEntries ? draft.pointsByEntries && null : draft.pointsByEntries,
    levels: draft.levels.map((level) =>
      editedLevel(level, { ante: anteEnabled && level.big > 0 ? level.ante : 0 }),
    ),
  };
}

export const hasAnte = (settings: PokerSettings) => settings.levels.some((level) => level.ante > 0);

/**
 * Al activar un extra o mover su corte se añade un descanso detrás para comprar en él, y se quita el que se
 * hubiera añadido para el corte de antes. Los que ha puesto la persona se quedan.
 */
export function withExtra(
  settings: PokerSettings,
  key: 'rebuy' | 'addOn',
  extra: PokerExtra | null,
): PokerSettings {
  const next: PokerSettings = { ...settings, [key]: extra };
  if (extra && extra.throughLevel === settings[key]?.throughLevel) return next;
  const kept = withoutOwnBreak(next, key);
  return extra ? withOwnBreak(kept, key) : kept;
}

/** Quita el descanso puesto para el corte anterior de `key`, si no lo aprovecha nadie. */
function withoutOwnBreak(settings: PokerSettings, key: 'rebuy' | 'addOn'): PokerSettings {
  const levels: DraftLevel[] = settings.levels;
  const index = levels.findIndex((level) => level.addedFor === key);
  if (index < 0) return settings;
  /** El corte cae en ese descanso o justo delante: se compra en él. */
  const uses = (extra: PokerExtra | null) =>
    extra !== null &&
    (extra.throughLevel === index + 1 ||
      (extra.throughLevel <= index && buyUntil(levels, extra.throughLevel) > index));
  if (uses(settings[key])) return settings;
  const other = key === 'rebuy' ? 'addOn' : 'rebuy';
  if (uses(settings[other])) {
    const handed: DraftLevel[] = levels.map((level, i) =>
      i === index ? { ...level, addedFor: other } : level,
    );
    return { ...settings, levels: handed };
  }
  return withoutLevel(settings, index);
}

/** Añade al final un descanso o un nivel como el último que se juega. */
export function withNewLevel(
  settings: PokerSettings,
  breakLevel: boolean,
  anteEnabled: boolean,
): PokerSettings {
  const previous = [...settings.levels].reverse().find((level) => level.big > 0);
  const level: BlindLevel = breakLevel
    ? { small: 0, big: 0, ante: 0, minutes: 10 }
    : {
        small: previous?.small ?? 25,
        big: previous?.big ?? 50,
        ante: anteEnabled ? previous?.ante || previous?.big || 50 : 0,
        minutes: previous?.minutes ?? 15,
      };
  return { ...settings, levels: [...settings.levels, level] };
}

/** Quita un nivel; el corte de las recompras y del add-on se queda en el mismo sitio. */
export function withoutLevel(settings: PokerSettings, index: number): PokerSettings {
  const levels = settings.levels.filter((_, i) => i !== index);
  const updateCutoff = (extra: PokerExtra | null) =>
    extra && {
      ...extra,
      throughLevel: Math.min(
        levels.length,
        Math.max(1, extra.throughLevel - Number(index + 1 <= extra.throughLevel)),
      ),
    };
  return {
    ...settings,
    levels,
    rebuy: updateCutoff(settings.rebuy),
    addOn: updateCutoff(settings.addOn),
  };
}

/** Qué falla en los niveles, diciendo cuál, o null si están bien: ni empiezan ni acaban en descanso y la grande supera a la pequeña. */
export function levelsError(levels: BlindLevel[]): string | null {
  const isBreak = (level: BlindLevel) => level.big === 0 && level.small === 0;
  if (isBreak(levels[0])) return 'El torneo no puede empezar con un descanso.';
  if (isBreak(levels[levels.length - 1])) return 'El torneo no puede acabar con un descanso.';
  const wrong = levels.findIndex(
    (level) => !isBreak(level) && !(level.small > 0 && level.small < level.big),
  );
  if (wrong < 0) return null;
  // Con la grande a cero no cuenta como nivel jugado, pero sigue siendo el siguiente al anterior.
  const number = playLevelNumber(levels, wrong) + (levels[wrong].big === 0 ? 1 : 0);
  return `Nivel ${number}: la ciega grande debe superar a la pequeña.`;
}

/** La estructura en una línea, sin contar los descansos: «12 niveles · 3 h 0 min · con recompras». */
export function structureText({ levels, rebuy, addOn }: PokerSettings) {
  const minutes = levels.reduce((sum, level) => sum + (level.minutes || 0), 0);
  const played = playLevelNumber(levels, levels.length - 1);
  return [
    `${played} ${played === 1 ? 'nivel' : 'niveles'}`,
    `${Math.floor(minutes / 60)} h ${minutes % 60} min`,
    rebuy ? 'con recompras' : 'sin recompras',
    ...(addOn ? ['con add-on'] : []),
  ].join(' · ');
}

/** Lo justo para reconocer un torneo: «18 jul · 10,00 € · 6 jugadores». */
export function templateLabel({ date, settings, results }: PokerSession) {
  const players = `${results.length} ${results.length === 1 ? 'jugador' : 'jugadores'}`;
  return `${shortDate(date)} · ${euros(settings.buyInCents)} · ${players}`;
}

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Hoy y los próximos viernes y sábado, los días de timba de siempre. */
export function quickDates(today = new Date()) {
  const picks = [{ value: isoDay(today), label: 'Hoy' }];
  for (const weekday of [5, 6]) {
    const date = new Date(today);
    date.setDate(today.getDate() + ((weekday - today.getDay() + 7) % 7 || 7));
    picks.push({ value: isoDay(date), label: `${WEEKDAYS[weekday]} ${date.getDate()}` });
  }
  return picks;
}

/** Si el sitio guardado es el que está escrito. */
export const isPlaceChosen = (schedule: Schedule, saved: PokerPlace) =>
  schedule.placeName.trim() === saved.name &&
  schedule.placeAddress.trim() === (saved.address ?? '');
