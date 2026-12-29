import { expect, it, vi } from 'vitest';
import {
  boardToday,
  leadersText,
  nameMap,
  podiumSteps,
  rulesSummary,
  standingRanks,
  winnerText,
} from '../../components/board/boardFormat';
import type { BoardMatchSummary, BoardStandings } from '../../services/endpoints/board';

const row = (playerId: number, leaguePoints: number, wins: number) =>
  ({
    playerId,
    leaguePoints,
    wins,
    played: 4,
    average: leaguePoints / 4,
    qualified: true,
  }) as BoardStandings['rows'][number];

it('los empatados comparten puesto y el siguiente salta', () => {
  expect(standingRanks([row(1, 6, 2), row(2, 6, 2), row(3, 1, 0)], 'TOTAL')).toEqual([1, 1, 3]);
  expect(standingRanks([row(1, 6, 3), row(2, 6, 2)], 'TOTAL')).toEqual([1, 2]);
});

it('el podio junta a los empatados y no pasa del tercer puesto', () => {
  const steps = (...rows: ReturnType<typeof row>[]) =>
    podiumSteps(rows, 'TOTAL').map(({ place, tied }) => [place, tied.map((item) => item.playerId)]);
  const zero = [row(3, 0, 0), row(4, 0, 0), row(5, 0, 0)];
  expect(steps(row(1, 6, 2), row(2, 3, 1), ...zero)).toEqual([
    [1, [1]],
    [2, [2]],
    [3, [3, 4, 5]],
  ]);
  expect(steps(row(1, 6, 2), row(2, 6, 2), row(3, 3, 1), row(4, 0, 0))).toEqual([
    [1, [1, 2]],
    [3, [3]],
  ]);
});

it('en cabeza salen los empatados', () => {
  expect(leadersText([])).toBeUndefined();
  expect(leadersText(['Ana'])).toBe('Ana');
  expect(leadersText(['Ana', 'Jokin'])).toBe('Ana y Jokin');
  expect(leadersText(['Ana', 'Jokin', 'Bea'])).toBe('Ana y 2 más');
});

const names = nameMap([
  { id: 1, name: 'Ana' },
  { id: 2, name: 'Jokin' },
  { id: 3, name: 'Bea' },
]);
const match = (...sides: { name?: string; playerIds: number[]; placement: number }[]) =>
  ({ status: 'FINISHED', sheet: 'FINAL', sides }) as unknown as BoardMatchSummary;

it('sin rival no gana nadie', () => {
  expect(winnerText(match({ playerIds: [1], placement: 1 }), names)).toBe('En solitario');
});

it('el verbo va con cuántos ganan', () => {
  const loser = { playerIds: [3], placement: 2 };
  expect(winnerText(match({ playerIds: [1], placement: 1 }, loser), names)).toBe('Gana Ana');
  expect(winnerText(match({ playerIds: [1, 2], placement: 1 }, loser), names)).toBe(
    'Ganan Ana y Jokin',
  );
  expect(
    winnerText(match({ name: 'Los Pinos', playerIds: [1, 2], placement: 1 }, loser), names),
  ).toBe('Gana Los Pinos');
  expect(
    winnerText(
      match({ playerIds: [1], placement: 1 }, { playerIds: [2], placement: 1 }, loser),
      names,
    ),
  ).toBe('Ganan Ana y Jokin');
});

it('hasta las 6:00 de Madrid sigue siendo el día de la noche anterior, como en el servidor', () => {
  vi.useFakeTimers();
  const at = (utc: string) => {
    vi.setSystemTime(new Date(utc));
    return boardToday();
  };
  expect(at('2026-12-29T04:59:00Z')).toBe('2026-12-28');
  expect(at('2026-12-29T05:00:00Z')).toBe('2026-12-29');
  expect(at('2026-07-01T03:59:00Z')).toBe('2026-06-30');
  expect(at('2026-07-01T04:00:00Z')).toBe('2026-07-01');
  vi.useRealTimers();
});

it('un objetivo o unos equipos que quedaran de otra manera de apuntar no se cuentan', () => {
  expect(rulesSummary('FINAL', { target: 100 })).toBe('Resultado final · gana quien más');
  expect(rulesSummary('COOP', { teams: 'TEAMS', target: 100 })).toBe('Cooperativo');
  expect(rulesSummary('ROUND_WINS', { target: 5 })).toContain('gana quien llega a 5');
});
