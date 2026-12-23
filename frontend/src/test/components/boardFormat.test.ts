import { expect, it } from 'vitest';
import { nameMap, winnerText } from '../../components/board/boardFormat';
import type { BoardMatchSummary } from '../../services/endpoints/board';

const names = nameMap([
  { id: 1, name: 'Ana' },
  { id: 2, name: 'Jokin' },
]);
const match = (...sides: { playerIds: number[]; placement: number }[]) =>
  ({ status: 'FINISHED', sheet: 'FINAL', sides }) as unknown as BoardMatchSummary;

it('sin rival no gana nadie', () => {
  expect(winnerText(match({ playerIds: [1], placement: 1 }), names)).toBe('En solitario');
  expect(
    winnerText(match({ playerIds: [1], placement: 1 }, { playerIds: [2], placement: 2 }), names),
  ).toBe('Gana Ana');
});
