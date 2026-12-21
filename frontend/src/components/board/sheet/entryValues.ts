import { useState } from 'react';
import type {
  BoardEntry,
  BoardField,
  BoardMatch,
  BoardValue,
} from '../../../services/endpoints/board';
import type { EntryInputProps } from './sheetTypes';

/** Número entero escrito a mano; null si está vacío o no es un número. */
export function parseWhole(text: string | undefined) {
  const clean = (text ?? '').replace(',', '.').trim();
  if (clean === '' || clean === '-') return null;
  const value = Number(clean);
  return Number.isFinite(value) ? Math.round(value) : null;
}

export const roundFieldsOf = (match: BoardMatch): BoardField[] =>
  (match.rules.fields ?? []).filter((field) => field.scope === 'ROUND');

/** Lo ya apuntado de un lado cuando se corrige. */
export const savedValue = (editing: BoardEntry | undefined, sideId: number) =>
  editing?.values.find((value) => value.sideId === sideId);

/** Guarda el apunte (nuevo o corregido); si va bien, cierra la corrección o deja la hoja en blanco. */
export async function sendEntry(
  { actions, editing, onDone }: Pick<EntryInputProps, 'actions' | 'editing' | 'onDone'>,
  values: BoardValue[],
  reset?: () => void,
) {
  const ok = editing ? await actions.edit(editing.id, values) : await actions.add(values);
  if (ok) {
    if (onDone) onDone();
    else reset?.();
  }
  return ok;
}

/** Contadores de cada lado en una ronda (tarjetas, faltas…); los que están a cero no se guardan. */
export function useCounters(match: BoardMatch, editing?: BoardEntry) {
  const [extras, setExtras] = useState<Record<number, Record<string, number>>>(() =>
    Object.fromEntries(
      match.sides.map((side) => [side.id, { ...(savedValue(editing, side.id)?.extras ?? {}) }]),
    ),
  );
  return {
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
  };
}

/** Bazas y categorías: una casilla con un número por lado y dato. */
export function useCells(match: BoardMatch, editing?: BoardEntry) {
  const [cells, setCells] = useState<Record<number, Record<string, string>>>(() =>
    Object.fromEntries(
      match.sides.map((side) => [
        side.id,
        Object.fromEntries(
          Object.entries(savedValue(editing, side.id)?.extras ?? {}).map(([key, amount]) => [
            key,
            String(amount),
          ]),
        ),
      ]),
    ),
  );
  return {
    text: (sideId: number, key: string) => cells[sideId]?.[key] ?? '',
    value: (sideId: number, key: string) => parseWhole(cells[sideId]?.[key]),
    set: (sideId: number, key: string, text: string) =>
      setCells((current) => ({
        ...current,
        [sideId]: { ...(current[sideId] ?? {}), [key]: text.replace(/[^\d-]/g, '') },
      })),
    reset: () => setCells({}),
  };
}
