import { useState } from 'react';
import type {
  BoardEntry,
  BoardField,
  BoardMatch,
  BoardValue,
} from '../../../services/endpoints/board';
import { confirmAction } from '../../../utils/confirmAction';
import { keptEntry } from './draft';
import type { EntryInputProps } from './sheetTypes';

/**
 * Número entero escrito a mano, con o sin punto (o espacio) de miles: «1.250» es 1250. Vacío es null, y lo que
 * no se entiende o lleva decimales, NaN: no se guarda nada parecido a lo escrito, se avisa.
 */
export function parseWhole(text: string | undefined): number | null {
  const clean = (text ?? '').trim().replace(/^-\s+/, '-');
  if (clean === '' || clean === '-') return null;
  if (/^-?\d+$/.test(clean)) return Number(clean);
  return /^-?[1-9]\d{0,2}([.\s])\d{3}(\1\d{3})*$/.test(clean)
    ? Number(clean.replace(/[.\s]/g, ''))
    : NaN;
}

/** Lo mismo donde solo caben de cero a `max` (minutos, bazas, puntos de liga): lo de fuera tampoco vale. */
export function parseUpTo(text: string | undefined, max = Infinity): number | null {
  const value = parseWhole(text);
  if (value === null) return (text ?? '').trim() === '' ? null : NaN;
  return value < 0 || value > max ? NaN : value;
}

/** El aviso de un número que no se entiende. */
export const notWhole = (text: string | undefined, allowed = 'solo números enteros') =>
  `«${text}» no vale: ${allowed}.`;

/** Lo que cabe donde un número no puede ser negativo. */
export const FROM_ZERO = 'solo números enteros desde 0';

export const roundFieldsOf = (match: BoardMatch): BoardField[] =>
  (match.rules.fields ?? []).filter((field) => field.scope === 'ROUND');

/** Lo ya apuntado de un lado cuando se corrige. */
export const savedValue = (editing: BoardEntry | undefined, sideId: number) =>
  editing?.values.find((value) => value.sideId === sideId);

/** Guarda el apunte (nuevo o corregido); si va bien, cierra la corrección o deja la hoja en blanco. */
export async function sendEntry(
  { match, actions, editing, onDone }: EntryInputProps,
  values: BoardValue[],
  reset?: () => void,
) {
  const ok = editing
    ? await actions.edit(editing.id, values)
    : await actions.add(values, match.entries.length);
  if (ok) {
    if (onDone) onDone();
    else reset?.();
  }
  return ok;
}

/** El resultado final cierra la partida: si falta alguien por apuntar, se pregunta antes. */
export const confirmMissing = async (missing: string[]) =>
  missing.length === 0 ||
  confirmAction({
    title: 'Faltan puntos',
    message: `Contarán como 0: ${missing.join(', ')}`,
    confirmLabel: 'Guardar igual',
  });

export type Counters = Record<number, Record<string, number>>;
type Cells = Record<number, Record<string, string>>;

/** Contadores de cada lado en una ronda (tarjetas, faltas…); los que están a cero no se guardan. */
export function useCounters(match: BoardMatch, editing?: BoardEntry, kept?: Counters) {
  const [extras, setExtras] = useState<Counters>(
    () =>
      kept ??
      Object.fromEntries(
        match.sides.map((side) => [side.id, { ...(savedValue(editing, side.id)?.extras ?? {}) }]),
      ),
  );
  return {
    all: extras,
    any: Object.values(extras).some((own) => Object.keys(own).length > 0),
    of: (sideId: number) => {
      const own = extras[sideId] ?? {};
      return Object.keys(own).length ? own : null;
    },
    add: (sideId: number, key: string, delta: number) =>
      setExtras((current) => {
        const own = { ...(current[sideId] ?? {}) };
        const next = Math.max(0, (own[key] ?? 0) + delta);
        if (next === 0) delete own[key];
        else own[key] = next;
        return { ...current, [sideId]: own };
      }),
    reset: () => setExtras({}),
    put: setExtras,
  };
}

/** Bazas y categorías: una casilla con un número por lado y dato, que se lee con `parse`. */
export function useCells(props: EntryInputProps, parse = parseWhole) {
  const { match, editing } = props;
  const [cells, setCells] = useState<Cells>(
    () =>
      (keptEntry(props)?.value as Cells | undefined) ??
      Object.fromEntries(
        match.sides.map((side) => [
          side.id,
          // Los ceros no se guardan: al corregir, lo que falta es un cero.
          Object.fromEntries(
            (editing ? roundFieldsOf(match) : []).map(({ key }) => [
              key,
              String(savedValue(editing, side.id)?.extras?.[key] ?? 0),
            ]),
          ),
        ]),
      ),
  );
  return {
    all: cells,
    text: (sideId: number, key: string) => cells[sideId]?.[key] ?? '',
    value: (sideId: number, key: string) => parse(cells[sideId]?.[key]),
    /** Lo primero escrito que no es un número entero («1,5»): con ello no se puede guardar. */
    wrong: Object.values(cells)
      .flatMap((own) => Object.values(own))
      .find((text) => Number.isNaN(parse(text))),
    set: (sideId: number, key: string, text: string) =>
      setCells((current) => ({
        ...current,
        [sideId]: { ...(current[sideId] ?? {}), [key]: text },
      })),
    reset: () => setCells({}),
    put: setCells,
  };
}

/** Un resultado por apartados con sus apartados puestos: también se puede dar solo el total. */
export const hasBreakdown = (match: BoardMatch) =>
  match.rules.mode === 'CATEGORIES' &&
  match.entries.some((entry) => entry.values.some((value) => value.extras));
