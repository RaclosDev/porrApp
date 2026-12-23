import { describe, expect, it } from 'vitest';
import { parseWhole } from '../../components/board/sheet/entryValues';

describe('número escrito a mano', () => {
  it.each([
    ['7', 7],
    ['-20', -20],
    ['1.250', 1250],
    ['1 250', 1250],
    ['-1.250', -1250],
    ['1.000.000', 1000000],
    [' 300 ', 300],
    ['007', 7],
  ])('«%s» es %i', (text, value) => expect(parseWhole(text)).toBe(value));

  it.each([undefined, '', ' ', '-'])('«%s» está vacío', (text) =>
    expect(parseWhole(text)).toBeNull(),
  );

  it.each([
    '1,5',
    '1.5',
    '1,250',
    '1.25',
    '1.2500',
    '0.500',
    '1.000,5',
    '1.000 000',
    '3--',
    '12.',
    'x',
  ])('«%s» no se entiende', (text) => expect(parseWhole(text)).toBeNaN());
});
