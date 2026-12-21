import { describe, expect, it } from 'vitest';
import type { SeasonStandingsTable } from '../../types/api';
import {
  assignZone,
  cleanZonePicks,
  pickedZone,
  tableComplete,
  zoneProgress,
  type ZonePicks,
} from '../../utils/seasonStandings';

/** Tabla pequeña: 2 a octavos, 2 al playoff y el resto fuera. */
const TABLE: SeasonStandingsTable = {
  key: '',
  title: null,
  teams: [1, 2, 3, 4, 5, 6].map((id) => ({
    id,
    name: `Equipo ${id}`,
    shortName: null,
    logo: null,
    rank: id,
  })),
  zones: [
    { key: 'direct', label: 'Octavos de final', tone: 'top', places: 2 },
    { key: 'playoff', label: 'Playoff', tone: 'middle', places: 2 },
  ],
  deducedZone: { key: 'out', label: 'Eliminado', tone: 'bottom', places: 2 },
};

const pick = (picks: ZonePicks, team: number, zone: string) => assignZone(picks, TABLE, team, zone);

describe('predicción de zonas', () => {
  it('pone un equipo en la zona, lo mueve a otra y lo quita al tocarlo otra vez', () => {
    let picks = pick({}, 1, 'direct').picks;
    expect(pickedZone(picks, '', 1)).toBe('direct');

    picks = pick(picks, 1, 'playoff').picks;
    expect(picks[''].direct).toEqual([]);
    expect(picks[''].playoff).toEqual([1]);

    picks = pick(picks, 1, 'playoff').picks;
    expect(pickedZone(picks, '', 1)).toBeNull();
  });

  it('una zona llena no admite más equipos y no cambia nada', () => {
    const full = pick(pick({}, 1, 'direct').picks, 2, 'direct').picks;

    const result = pick(full, 3, 'direct');

    expect(result.full).toBe(true);
    expect(result.picks).toBe(full);
  });

  it('con todas las zonas que se eligen llenas, la tabla está completa', () => {
    let picks: ZonePicks = {};
    for (const [team, zone] of [
      [1, 'direct'],
      [2, 'direct'],
      [3, 'playoff'],
    ] as const)
      picks = pick(picks, team, zone).picks;
    expect(tableComplete(picks, TABLE)).toBe(false);
    expect(zoneProgress(picks, [TABLE])).toEqual({ chosen: 3, total: 4 });

    picks = pick(picks, 4, 'playoff').picks;
    expect(tableComplete(picks, TABLE)).toBe(true);
  });

  it('lo que se guarda no lleva zonas vacías, zonas que no se eligen ni equipos de fuera de la tabla', () => {
    const saved: ZonePicks = {
      '': { direct: [1, 99, 2, 3], playoff: [], out: [5] },
      'Otra tabla': { direct: [1] },
    };

    expect(cleanZonePicks(saved, [TABLE])).toEqual({ '': { direct: [1, 2] } });
  });
});
