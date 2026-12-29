import { describe, expect, it } from 'vitest';
import {
  currentRoundMatches,
  fixtureAsMatch,
  hasShownScore,
  isLiveMatch,
  undatedRoundTitles,
  upcomingMatches,
} from '../../utils/homeMatches';
import type { MatchdayFixture } from '../../types/api';
import { game } from '../fixtures';

const NOW = Date.parse('2026-11-08T12:00:00Z');

describe('isLiveMatch', () => {
  it('is live only when ESPN says so, never because kick-off has passed', () => {
    const base = { home: 'Athletic Club', away: 'Getafe', date: '2026-10-25T13:00:00Z' };
    expect(isLiveMatch(game({ ...base, status: 'SCHEDULED' }))).toBe(false);
    expect(isLiveMatch(game({ ...base, status: 'LIVE' }))).toBe(true);
    expect(isLiveMatch(game({ ...base, status: 'LIVE', finished: true }))).toBe(false);
  });

  it('an event without teams (a Grand Prix, an undecided tie) is never a live match', () => {
    expect(isLiveMatch(game({ home: 'Por definir', away: 'Por definir', status: 'LIVE' }))).toBe(
      false,
    );
    expect(isLiveMatch(game({ home: '', away: 'Brasil', status: 'LIVE' }))).toBe(false);
  });
});

describe('hasShownScore', () => {
  it('hides a 0-0 of a match that has not started', () => {
    const notStarted = game({
      home: 'A',
      away: 'B',
      status: 'SCHEDULED',
      home_score: 0,
      away_score: 0,
    });
    expect(hasShownScore(notStarted)).toBe(false);
    expect(hasShownScore({ ...notStarted, status: 'LIVE' })).toBe(true);
    expect(hasShownScore({ ...notStarted, finished: true, status: 'FINISHED' })).toBe(true);
  });
});

describe('upcomingMatches', () => {
  it('does not show last season results while the next playoffs have not started', () => {
    const finals = game({
      id: 1,
      home: 'Thunder',
      away: 'Knicks',
      date: '2026-06-14T00:00:00Z',
      status: 'FINISHED',
      finished: true,
    });
    expect(upcomingMatches([finals], undefined, NOW)).toEqual({ finished: true, matches: [] });
    const recent = { ...finals, id: 2, date: '2026-10-30T00:00:00Z' };
    expect(upcomingMatches([finals, recent], undefined, NOW).matches).toEqual([recent]);
  });

  it('never lists past matches as upcoming nor placeholders as matches', () => {
    const { finished, matches } = upcomingMatches(
      [
        game({
          id: 1,
          home: 'Barcelona',
          away: 'Real Madrid',
          date: '2026-10-25T20:00:00Z',
          status: 'SCHEDULED',
        }),
        game({
          id: 2,
          home: 'Por definir',
          away: 'Por definir',
          date: '2026-11-07T18:00:00Z',
          status: 'LIVE',
        }),
        game({
          id: 3,
          home: 'Gen.G',
          away: 'Invictus',
          date: '2026-11-08T11:00:00Z',
          status: 'LIVE',
        }),
        game({
          id: 4,
          home: 'Sevilla',
          away: 'Osasuna',
          date: '2026-11-09T20:00:00Z',
          status: 'SCHEDULED',
        }),
      ],
      6,
      NOW,
    );
    expect(finished).toBe(false);
    expect(matches.map((m) => m.id)).toEqual([3, 4]);
  });
});

describe('currentRoundMatches', () => {
  const week = (played: number, total: number) =>
    Array.from({ length: total }, (_, i) =>
      game({
        id: i + 1,
        home: `Local ${i}`,
        away: `Visitante ${i}`,
        round: 'Semana 3',
        date: new Date(Date.parse('2026-11-02T00:00:00Z') + i * 3_600_000).toISOString(),
        finished: i < played,
        status: i < played ? 'FINISHED' : 'SCHEDULED',
      }),
    );

  const ids = (list: { id: number }[]) => list.map((m) => m.id);

  it('un adelantado de una jornada posterior no la convierte en la actual: va con ella', () => {
    const at = (id: number, round: string, date: string, finished = false) =>
      game({
        id,
        home: `Local ${id}`,
        away: `Visitante ${id}`,
        round,
        date,
        finished,
        status: finished ? 'FINISHED' : 'SCHEDULED',
      });
    const season = [
      at(1, 'Jornada 14', '2026-11-30T20:00:00Z', true),
      at(2, 'Jornada 23', '2026-12-02T18:00:00Z'),
      at(3, 'Jornada 15', '2026-12-04T20:00:00Z'),
      at(4, 'Jornada 15', '2026-12-05T13:00:00Z'),
      at(5, 'Jornada 23', '2027-02-07T20:00:00Z'),
    ];
    const { round, matches, earlyRounds, lateRounds } = currentRoundMatches(season);
    expect(round).toBe('Jornada 15');
    // El adelantado va con la jornada en curso, marcado con la suya; el resto de la 23, no.
    expect(ids(matches)).toEqual([2, 3, 4]);
    expect(earlyRounds.get(2)).toBe('Jornada 23');
    expect(lateRounds.size).toBe(0);

    // La lista recortada del servidor marca el adelantado como de otra jornada.
    const server = currentRoundMatches(season.slice(1, 4), new Set([2]));
    expect(server.round).toBe('Jornada 15');
    expect(ids(server.matches)).toEqual([2, 3, 4]);
    expect(server.earlyRounds.get(2)).toBe('Jornada 23');
  });

  it('a mitad de jornada, primero lo que queda y después los resultados, el último arriba', () => {
    const { matches, flipped } = currentRoundMatches(week(5, 10));
    expect(ids(matches)).toEqual([6, 7, 8, 9, 10, 5, 4, 3, 2, 1]);
    expect(ids(flipped)).toEqual([5, 4, 3, 2, 1, 6, 7, 8, 9, 10]);
  });

  it('con un solo partido por jugar, ese va arriba aunque el último resultado sea más reciente', () => {
    const { matches, flipped } = currentRoundMatches(week(9, 10));
    expect(ids(matches)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(ids(flipped)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 10]);
  });

  it('con un partido en juego, lo pendiente va siempre primero', () => {
    const games = week(5, 10);
    games[5] = { ...games[5], status: 'IN_PROGRESS' };
    expect(ids(currentRoundMatches(games).matches)[0]).toBe(6);
  });

  it('sin nada jugado todavía, la jornada va entera y sin bloques', () => {
    const { matches, flipped } = currentRoundMatches(week(0, 10));
    expect(matches).toHaveLength(10);
    expect(flipped).toEqual([]);
  });

  it('una jornada ya acabada va entera y sin bloques', () => {
    const { matches, flipped } = currentRoundMatches(week(10, 10));
    expect(ids(matches)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(flipped).toEqual([]);
  });

  it('de una semana de la NBA enseña los siguientes partidos y guarda sitio para los últimos resultados', () => {
    const { round, matches } = currentRoundMatches(week(46, 54));
    expect(round).toBe('Semana 3');
    expect(ids(matches)).toEqual([47, 48, 49, 50, 51, 52, 53, 46, 45, 44]);
  });

  it('con la semana recién empezada, desde el primer partido', () => {
    expect(currentRoundMatches(week(0, 50)).matches.map((m) => m.id)[0]).toBe(1);
  });

  describe('un aplazado con fecha nueva', () => {
    const fixture = (id: number, round: string, date: string, finished: boolean) =>
      game({
        id,
        home: `Local ${id}`,
        away: `Visitante ${id}`,
        round,
        date,
        finished,
        status: finished ? 'FINISHED' : 'SCHEDULED',
      });
    // Jornada 8 jugada en octubre salvo el Rayo-Athletic, que pasa al 9 de diciembre.
    const season = [
      fixture(81, 'Jornada 8', '2026-10-18T16:00:00Z', true),
      fixture(82, 'Jornada 8', '2026-10-19T19:00:00Z', true),
      fixture(83, 'Jornada 8', '2026-12-09T19:00:00Z', false),
      fixture(141, 'Jornada 14', '2026-11-28T16:00:00Z', false),
      fixture(142, 'Jornada 14', '2026-11-30T20:00:00Z', false),
      fixture(171, 'Jornada 17', '2026-12-12T16:00:00Z', false),
    ];

    it('no retiene la jornada: la portada enseña la que toca', () => {
      const { round, matches, lateRounds } = currentRoundMatches(season);
      expect(round).toBe('Jornada 14');
      expect(ids(matches)).toEqual([141, 142]);
      expect(lateRounds.size).toBe(0);
    });

    it('va con la jornada en la que se juega, marcado con la suya', () => {
      const later = season.map((match) =>
        match.round === 'Jornada 14' ? { ...match, finished: true, status: 'FINISHED' } : match,
      );
      const { round, matches, lateRounds } = currentRoundMatches(later);
      expect(round).toBe('Jornada 17');
      expect(ids(matches)).toEqual([83, 171]);
      expect(lateRounds.get(83)).toBe('Jornada 8');
    });

    it('en la lista recortada del servidor, el de una jornada anterior va con la actual', () => {
      const current = [season[2], season[5]];
      const { round, lateRounds } = currentRoundMatches(current, new Set([83]));
      expect(round).toBe('Jornada 17');
      expect(lateRounds.get(83)).toBe('Jornada 8');
    });

    it('si ya no queda otra cosa por jugar, su jornada vuelve a ser la actual', () => {
      const { round } = currentRoundMatches(season.slice(0, 3));
      expect(round).toBe('Jornada 8');
    });
  });
});

describe('cuadro propio con cruces sin fecha', () => {
  const played = (id: number, round: string, date: string | null) =>
    game({
      id,
      home: `L${id}`,
      away: `V${id}`,
      round,
      date,
      finished: true,
      status: 'FINISHED',
    });
  const games = [
    played(1, 'group', '2026-11-07T18:00:00Z'),
    played(2, 'bracket-1', '2026-11-05T18:00:00Z'),
    played(3, 'bracket-1', '2026-11-06T18:00:00Z'),
    played(4, 'bracket-2', null),
  ];

  it('la final sin fecha sale la primera, y luego por rondas', () => {
    expect(upcomingMatches(games, Infinity, NOW).matches.map((match) => match.id)).toEqual([
      4, 3, 2, 1,
    ]);
  });

  it('la nombra por su ronda', () => {
    expect([...undatedRoundTitles(games)]).toEqual([[4, 'Final']]);
  });
});

it('un partido de la jornada conserva quién lo ha ganado, también sin marcador', () => {
  const winner = (winnerSign: '1' | '2' | null) =>
    fixtureAsMatch({ homeTeam: 'Medvedev', awayTeam: 'Tsitsipas', winnerSign } as MatchdayFixture)
      .winner;
  expect([winner('1'), winner('2'), winner(null)]).toEqual(['Medvedev', 'Tsitsipas', null]);
});
