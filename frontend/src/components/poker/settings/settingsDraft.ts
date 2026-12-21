import type {
  BlindLevel,
  PokerExtra,
  PokerPlace,
  PokerSession,
  PokerSettings,
} from '../../../services/endpoints/poker';
import { isoDay } from '../../../utils/format';
import { euros, shortDate, withBreakAfterCutoff } from '../pokerFormat';

/** Niveles que admite un torneo, descansos incluidos. */
export const MAX_LEVELS = 30;

/** Cuándo y dónde se juega, tal como se escribe en el formulario. */
export interface Schedule {
  day: string;
  hour: string;
  placeName: string;
  placeAddress: string;
}

/** Ajustes de partida del formulario, con el descanso tras cada corte de compra. */
export const draftFrom = (settings: PokerSettings) =>
  withBreakAfterCutoff(withBreakAfterCutoff(settings, 'rebuy'), 'addOn');

export const hasAnte = (settings: PokerSettings) => settings.levels.some((level) => level.ante > 0);

/** Al activar un extra o mover su corte se añade un descanso detrás para comprar en él. */
export function withExtra(
  settings: PokerSettings,
  key: 'rebuy' | 'addOn',
  extra: PokerExtra | null,
): PokerSettings {
  const next = { ...settings, [key]: extra };
  const moved = extra && extra.throughLevel !== settings[key]?.throughLevel;
  return moved ? withBreakAfterCutoff(next, key) : next;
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

/** Empieza y acaba en un nivel de ciegas, y en todos la grande supera a la pequeña. */
export const levelsAreValid = (levels: BlindLevel[]) =>
  levels[0].big > 0 &&
  levels[levels.length - 1].big > 0 &&
  levels.every((level) => level.big === 0 || (level.small !== 0 && level.small < level.big));

/** La estructura en una línea: «12 niveles · 3 h 0 min · con recompras». */
export function structureText({ levels, rebuy, addOn }: PokerSettings) {
  const minutes = levels.reduce((sum, level) => sum + (level.minutes || 0), 0);
  return [
    `${levels.length} ${levels.length === 1 ? 'nivel' : 'niveles'}`,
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
