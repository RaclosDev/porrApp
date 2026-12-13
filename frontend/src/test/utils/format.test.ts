import { describe, expect, it } from 'vitest';
import { isoDay, longDay, parseIsoDay, plural } from '../../utils/format';

describe('formato común', () => {
  it('escribe y lee un día en la hora local, sin saltar de fecha', () => {
    expect(isoDay(new Date(2026, 11, 5, 23, 59))).toBe('2026-12-05');
    expect(isoDay(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01');
    const day = parseIsoDay('2026-12-05');
    expect([day.getFullYear(), day.getMonth(), day.getDate()]).toEqual([2026, 11, 5]);
    expect(isoDay(parseIsoDay('2026-03-29'))).toBe('2026-03-29');
  });

  it('dice el día con su nombre y sin año', () => {
    expect(longDay(parseIsoDay('2026-12-05'))).toBe('sábado, 5 de diciembre');
  });

  it('pone el plural solo cuando no es uno', () => {
    expect(plural(1, 'partida', 'partidas')).toBe('1 partida');
    expect(plural(0, 'partida', 'partidas')).toBe('0 partidas');
    expect(plural(3, 'partida', 'partidas')).toBe('3 partidas');
  });
});
