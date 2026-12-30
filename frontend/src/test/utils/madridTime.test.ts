import { describe, expect, it } from 'vitest';
import { toMadridLocal } from '../../utils/madridTime';

describe('madridTime', () => {
  it('da la hora de Madrid de un instante en el formato de un datetime-local', () => {
    expect(toMadridLocal(Date.parse('2026-12-01T19:00:00Z'))).toBe('2026-12-01T20:00');
    expect(toMadridLocal(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02T00:30');
  });
});
