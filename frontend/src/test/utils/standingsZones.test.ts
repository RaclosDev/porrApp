import { describe, expect, it } from 'vitest';
import type { LeagueStanding, StandingsZone } from '../../types/api';
import { zonesInTable } from '../../utils/standingsZones';

const direct: StandingsZone = { key: 'direct', label: 'Octavos de final', tone: 'top' };
const playoff: StandingsZone = { key: 'playoff', label: 'Playoff de octavos', tone: 'middle' };

const standing = (rank: number, zone: StandingsZone | null): LeagueStanding => ({
  rank,
  teamName: `Club ${rank}`,
  teamLogo: null,
  points: 0,
  gamesPlayed: 0,
  wins: 0,
  ties: 0,
  losses: 0,
  goalDiff: 0,
  goalsFor: 0,
  goalsAgainst: 0,
  zone,
});

describe('zonesInTable', () => {
  it('saca la leyenda de las zonas que traen las filas, en su orden y sin repetir', () => {
    expect(
      zonesInTable([
        standing(1, direct),
        standing(2, direct),
        standing(9, playoff),
        standing(20, null),
      ]),
    ).toEqual([direct, playoff]);
  });

  it('sin zonas no hay leyenda', () => {
    expect(zonesInTable([standing(1, null)])).toEqual([]);
    expect(zonesInTable([])).toEqual([]);
  });
});
