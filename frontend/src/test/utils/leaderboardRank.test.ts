import { describe, expect, it } from 'vitest';
import type { MatchdayPoints, ParticipantScore } from '../../types/api';
import { rankByTotal, rankedCount, rankMovement } from '../../utils/leaderboardRank';

const row = (id: number, total: number, pending = false) =>
  ({ id, userId: id, name: 'Ana', total, pending }) as ParticipantScore;

describe('rankMovement', () => {
  const day = (pointsByPrediction: Record<string, number>) =>
    ({ label: 'J', pointsByPrediction }) as unknown as MatchdayPoints;

  it('dice cuántos puestos se ganan y se pierden con la última jornada', () => {
    // Antes: 1 con 20, 2 con 15, 3 con 10. La 3 suma 12 y pasa a ser primera.
    const rows = [row(3, 22), row(1, 20), row(2, 15)];
    const days = [day({ '1': 20, '2': 15, '3': 10 }), day({ '3': 12 })];
    expect([...rankMovement(rows, days, days[1])]).toEqual([
      [3, 2],
      [1, -1],
      [2, -1],
    ]);
  });

  it('con empates usa el mismo puesto compartido que la general', () => {
    const rows = [row(1, 20), row(2, 20)];
    const days = [day({ '1': 20, '2': 15 }), day({ '2': 5 })];
    expect([...rankMovement(rows, days, days[1])]).toEqual([[2, 1]]);
  });

  it('sin jornada anterior con puntos no hay con qué comparar', () => {
    const rows = [row(1, 5), row(2, 3)];
    const days = [day({}), day({ '1': 5, '2': 3 }), day({})];
    expect(rankMovement(rows, days, days[1]).size).toBe(0);
    expect(rankMovement(rows, days, null).size).toBe(0);
  });

  it('no dice nada de quien no ha pagado ni de quien antes no tenía puntos', () => {
    const rows = [row(1, 30, true), row(2, 9), row(3, 8)];
    const days = [day({ '1': 25, '3': 8 }), day({ '1': 5, '2': 9 })];
    // La 2 entra directa al primer puesto; la 3 baja.
    expect([...rankMovement(rows, days, days[1])]).toEqual([[3, -1]]);
  });
});

describe('rankByTotal', () => {
  it('shares the place on ties and skips nobody, like the full leaderboard', () => {
    const rows = [row(1, 30), row(2, 30), row(3, 20), row(4, 10)];
    const ranks = rankByTotal(rows);
    expect(rows.map((r) => ranks.get(r))).toEqual([1, 1, 2, 3]);
  });

  it('leaves out whoever has the fee pending, even with more points', () => {
    const rows = [row(1, 50, true), row(2, 30), row(3, 20)];
    const ranks = rankByTotal(rows);
    expect(rows.map((r) => ranks.get(r))).toEqual([null, 1, 2]);
    expect(rankedCount(rows)).toBe(2);
  });
});
