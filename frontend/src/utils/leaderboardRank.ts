import type { MatchdayPoints, ParticipantScore } from '../types/api';

/**
 * Puesto de cada fila por puntos totales, con el mismo criterio que la clasificación completa:
 * los empatados comparten puesto, el siguiente es el consecutivo, y quien tiene la cuota pendiente
 * no cuenta ni tiene puesto (null).
 */
export function rankByTotal(
  rows: readonly ParticipantScore[],
): Map<ParticipantScore, number | null> {
  const totals = [...new Set(rows.filter((r) => !r.pending).map((r) => r.total || 0))].sort(
    (a, b) => b - a,
  );
  return new Map(
    rows.map((row) => [row, row.pending ? null : totals.indexOf(row.total || 0) + 1] as const),
  );
}

/**
 * Puestos que ha subido (positivo) o bajado (negativo) cada pronóstico en la general con `last`, la última
 * jornada con puntos. Vacío si antes de ella nadie había puntuado: no hay clasificación con la que comparar.
 * Quien no tenía puntos antes tampoco sale, porque puede que aún no jugara.
 */
export function rankMovement(
  rows: readonly ParticipantScore[],
  matchdays: readonly MatchdayPoints[],
  last: MatchdayPoints | null,
): Map<number, number> {
  const moves = new Map<number, number>();
  const index = last ? matchdays.indexOf(last) : -1;
  const scoredBefore = matchdays
    .slice(0, Math.max(index, 0))
    .some((matchday) => Object.values(matchday.pointsByPrediction).some((points) => points > 0));
  if (!last || !scoredBefore) return moves;
  const before = rows.map((row) => ({
    ...row,
    total: (row.total || 0) - (last.pointsByPrediction[String(row.id)] ?? 0),
  }));
  const ranksNow = rankByTotal(rows);
  const ranksBefore = rankByTotal(before);
  rows.forEach((row, i) => {
    const now = ranksNow.get(row);
    const then = ranksBefore.get(before[i]);
    if (now && then && before[i].total > 0 && now !== then) moves.set(row.id, then - now);
  });
  return moves;
}

/** Primero con 0 puntos es que todos van a cero (no hay puntos negativos): ese puesto no dice nada. */
export const nobodyHasScored = (
  rank: number | null | undefined,
  points: number | null | undefined,
) => rank === 1 && !points;

/** Cuántos cuentan para el puesto: quien no tiene la cuota pendiente. */
export const rankedCount = (rows: readonly ParticipantScore[]) =>
  rows.filter((r) => !r.pending).length;
