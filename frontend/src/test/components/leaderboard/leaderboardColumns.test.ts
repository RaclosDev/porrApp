import { describe, expect, it } from 'vitest';
import {
  compactMatchdayLabel,
  isOwnRow,
  leaderboardColumns,
} from '../../../components/leaderboard/leaderboardColumns';

const keys = (options: Parameters<typeof leaderboardColumns>[0]) =>
  leaderboardColumns(options).map((col) => col.key);

const base = {
  isMatchday: false,
  ownBracket: false,
  pichichi: false,
  ownBracketHasGroupPoints: false,
  selectedMatchday: null,
};

describe('leaderboardColumns', () => {
  it('shows every World Cup phase, plus the scorer when the league counts it', () => {
    expect(keys(base)).toEqual(['total', 'matchPoints', 'r1', 'r32', 'r16', 'qf', 'sf', 'finals']);
    expect(keys({ ...base, pichichi: true }).slice(-1)).toEqual(['scorer']);
  });

  it('shows only the rounds the league tournament plays', () => {
    const fromRoundOf16 = { firstRound: 'r16', thirdPlaceMatch: false } as const;
    expect(keys({ ...base, tournament: fromRoundOf16 })).toEqual([
      'total',
      'matchPoints',
      'r1',
      'r16',
      'qf',
      'sf',
      'finals',
    ]);
    expect(
      leaderboardColumns({ ...base, tournament: fromRoundOf16 }).map((col) => col.label),
    ).not.toContain('Dieciseisavos');
    expect(keys({ ...base, tournament: { firstRound: 'qf', thirdPlaceMatch: true } })).toEqual([
      'total',
      'matchPoints',
      'r1',
      'qf',
      'sf',
      'finals',
    ]);
    // Sin el dato (servidor anterior) y con el del Mundial, las mismas columnas de siempre.
    expect(keys({ ...base, tournament: null })).toEqual(keys(base));
    expect(keys({ ...base, tournament: { firstRound: 'r32', thirdPlaceMatch: true } })).toEqual(
      keys(base),
    );
  });

  it('leaves out groups and matchdays when the league only predicts the knockouts', () => {
    expect(keys({ ...base, knockoutsOnly: true })).toEqual([
      'total',
      'r32',
      'r16',
      'qf',
      'sf',
      'finals',
    ]);
  });

  it('shows groups in an own bracket only when someone scored there', () => {
    expect(keys({ ...base, ownBracket: true })).toEqual(['total', 'r32']);
    expect(keys({ ...base, ownBracket: true, ownBracketHasGroupPoints: true })).toEqual([
      'total',
      'r1',
      'r32',
    ]);
  });

  it('shows the selected matchday with a short label in matchday leagues', () => {
    const [, matchday] = leaderboardColumns({
      ...base,
      isMatchday: true,
      selectedMatchday: 'Jornada 12',
    });
    expect(matchday).toMatchObject({ key: 'matchday', shortLabel: 'J12', kind: 'matchday' });
    expect(keys({ ...base, isMatchday: true })).toEqual(['total', 'matchPoints']);
    // Sin jornadas aún: el rótulo largo aplastaba los nombres en el móvil.
    expect(leaderboardColumns({ ...base, isMatchday: true })[1].shortLabel).toBe('Jorn.');
  });
  it('la temporada completa enseña una columna por fase que juega, en su orden', () => {
    expect(keys({ ...base, seasonPhases: ['KNOCKOUTS', 'STANDINGS'] })).toEqual([
      'total',
      'standings',
      'r32',
    ]);
    expect(keys({ ...base, seasonPhases: ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'] })).toEqual([
      'total',
      'standings',
      'matchPoints',
      'r32',
    ]);
  });
});

describe('leaderboard helpers', () => {
  it('shortens matchday labels', () => {
    expect(compactMatchdayLabel('Fecha 2026-03-14')).toBe('14/03');
    expect(compactMatchdayLabel('UFC 335: Oliveira vs. Lopes')).toBe('335');
    expect(compactMatchdayLabel('UFC Fight Night: Allen vs. Costa')).toBe('Vel.');
    expect(compactMatchdayLabel('Octavos')).toBe('Octavos');
    expect(compactMatchdayLabel('Semana 9')).toBe('S9');
    expect(compactMatchdayLabel('Semana 2026-12-14')).toBe('14/12');
    expect(compactMatchdayLabel('Super Bowl')).toBe('SB');
    expect(compactMatchdayLabel('Ronda de comodines')).toBe('WC');
    expect(compactMatchdayLabel(null)).toBe('');
  });

  it('recognises the own row by id and, without ids, by name', () => {
    expect(isOwnRow({ userId: 7, name: 'Ana' }, '7', 'Bea')).toBe(true);
    expect(isOwnRow({ userId: 8, name: 'Ana' }, '7', 'Ana')).toBe(false);
    expect(isOwnRow({ name: 'Ana' }, null, 'Ana')).toBe(true);
  });
});
