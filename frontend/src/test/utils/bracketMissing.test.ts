import { expect, it } from 'vitest';
import type { TeamPair } from '../../types/api';
import { missingBracketPicks } from '../../utils/bracketMissing';

const full = {
  qf: [
    ['A', 'B'],
    ['C', 'D'],
    ['E', 'F'],
    ['G', 'H'],
  ] as TeamPair[],
  sf: [
    ['A', 'C'],
    ['E', 'G'],
  ] as TeamPair[],
  final: ['A', 'E'] as TeamPair,
  champion: 'A',
  thirdPlaceMatch: ['C', 'G'] as TeamPair,
  thirdPlaceWinner: 'C',
};

it('dice cuántos cruces faltan, y el campeón', () => {
  expect(missingBracketPicks(full)).toBe('');
  expect(missingBracketPicks({ ...full, champion: null })).toBe('Falta el campeón');
  expect(missingBracketPicks({ ...full, thirdPlaceWinner: null })).toBe('Falta el tercer puesto');
  expect(missingBracketPicks({ ...full, final: [null, 'E'] })).toBe('Falta 1 cruce');
  expect(missingBracketPicks({ ...full, final: [null, 'E'], champion: null })).toBe(
    'Faltan 1 cruce y el campeón',
  );
  expect(missingBracketPicks({ ...full, final: undefined, thirdPlaceWinner: null })).toBe(
    'Faltan 3 cruces',
  );
});

it('sin partido por el tercer puesto no lo pide', () => {
  const none = { ...full, thirdPlaceMatch: undefined, thirdPlaceWinner: null };
  expect(missingBracketPicks(none, false)).toBe('');
});
