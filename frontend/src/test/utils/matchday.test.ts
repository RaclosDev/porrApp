import { describe, expect, it } from 'vitest';
import type { MatchdayFixture, MatchdayPoints } from '../../types/api';
import {
  formatMatchDate,
  filterFixtures,
  parseDraft,
  rankingMatchday,
  resolveRound,
  displayRoundLabel,
  roundLabelFor,
  roundsFromFixtures,
  roundsFromMatchdays,
  sortNumberedRounds,
  allowsDraw,
  closePastDeadline,
  finishedLabel,
  resultNote,
  liveLabel,
  scoringDetailsText,
  survivorUsedTeams,
  withSign,
  type Draft,
} from '../../utils/matchday';
import {
  buildSubmission,
  editDraft,
  mergeDraftWithServer,
  withoutSaved,
} from '../../utils/unsentMatchday';

const fixture = (matchId: number, extra: Partial<MatchdayFixture> = {}): MatchdayFixture => ({
  matchId,
  homeTeam: `Local ${matchId}`,
  awayTeam: `Visitante ${matchId}`,
  homeTeamId: null,
  awayTeamId: null,
  homeTeamLogo: null,
  awayTeamLogo: null,
  matchDate: '2099-01-01T20:00:00',
  round: 'Jornada 1',
  groupName: null,
  finished: false,
  status: null,
  actualHomeScore: null,
  actualAwayScore: null,
  displayClock: null,
  predHomeScore: null,
  predAwayScore: null,
  predSign: null,
  locked: false,
  lockReason: null,
  pointsAwarded: null,
  isExactScore: null,
  isCorrectSign: null,
  scoringDetails: null,
  ...extra,
});

const pred = (homeScore: string, awayScore: string, sign = '') => ({ homeScore, awayScore, sign });

describe('displayRoundLabel', () => {
  it('muestra las jornadas por fecha como día de la semana y no toca las demás', () => {
    expect(displayRoundLabel('Fecha 2026-11-24')).toBe('Martes 24 nov');
    expect(displayRoundLabel('Jornada 3')).toBe('Jornada 3');
    expect(displayRoundLabel('Grupo A')).toBe('Grupo A');
  });

  it('nombra como el servidor la fase de grupos de las Finals y el play-in', () => {
    expect(displayRoundLabel('roundrobin')).toBe('Fase de grupos');
    expect(displayRoundLabel('playin')).toBe('Play-in');
  });

  it('nombra en castellano las rondas de la Copa del Rey antes de dieciseisavos', () => {
    expect(displayRoundLabel('qualifying')).toBe('Ronda previa');
    expect(displayRoundLabel('round1')).toBe('Primera ronda');
    expect(displayRoundLabel('round2')).toBe('Segunda ronda');
  });
});

describe('roundLabelFor', () => {
  it('uses the group, then the round, then the calendar date', () => {
    expect(roundLabelFor(fixture(1, { groupName: 'A', round: 'group' }))).toBe('Grupo A');
    expect(roundLabelFor(fixture(1, { round: 'Jornada 3' }))).toBe('Jornada 3');
    expect(roundLabelFor(fixture(1, { round: 'group' }))).toBe('Fecha 2099-01-01');
    expect(roundLabelFor(fixture(1, { round: null, matchDate: null }))).toBe('Sin jornada');
  });
});

describe('round lists', () => {
  it('derives the rounds and the first unfinished one from the fixtures', () => {
    const list = roundsFromFixtures([
      fixture(1, { round: 'Jornada 1', finished: true }),
      fixture(2, { round: 'Jornada 2' }),
      fixture(3, { round: 'Jornada 2', finished: true }),
      fixture(4, { round: 'Jornada 3' }),
    ]);
    expect(list).toEqual({ rounds: ['Jornada 1', 'Jornada 2', 'Jornada 3'], current: 'Jornada 2' });
  });

  it('sorts numbered matchdays by number even when a postponed match comes later', () => {
    const list = roundsFromFixtures([
      fixture(1, { round: 'Jornada 3', finished: true }),
      fixture(2, { round: 'Jornada 6' }),
      fixture(3, { round: 'Jornada 4' }),
      fixture(4, { round: 'Jornada 5' }),
    ]);
    expect(list).toEqual({
      rounds: ['Jornada 3', 'Jornada 4', 'Jornada 5', 'Jornada 6'],
      current: 'Jornada 4',
    });
    expect(sortNumberedRounds(['Jornada 2', 'Octavos', 'Jornada 1'])).toEqual([
      'Jornada 1',
      'Octavos',
      'Jornada 2',
    ]);
  });

  it('ordena las semanas de la NFL por número y deja los playoffs detrás', () => {
    expect(
      sortNumberedRounds(['Semana 9', 'Semana 10', 'Semana 18', 'Semana 2', 'Super Bowl']),
    ).toEqual(['Semana 2', 'Semana 9', 'Semana 10', 'Semana 18', 'Super Bowl']);
    expect(allowsDraw('AMERICAN_FOOTBALL')).toBe(false);
    expect(allowsDraw('FOOTBALL')).toBe(true);
    expect(allowsDraw(undefined)).toBe(true);
  });

  it('solo deja predecir el empate en el fútbol', () => {
    expect(allowsDraw('LEAGUE_OF_LEGENDS')).toBe(false);
    expect(allowsDraw('BASKETBALL')).toBe(false);
    expect(allowsDraw('TENNIS')).toBe(false);
    expect(allowsDraw(null)).toBe(true);
  });

  it('dice si un partido acabó en la prórroga o en los penaltis', () => {
    expect(resultNote('OT')).toBe('prórroga');
    expect(resultNote('2OT')).toBe('2 prórrogas');
    expect(resultNote('AET')).toBe('prórroga');
    expect(resultNote('PEN 4-2')).toBe('4-2 en penaltis');
    expect(resultNote("90'")).toBeNull();
    expect(resultNote(null)).toBeNull();
    expect(finishedLabel('OT')).toBe('Final · prórroga');
    expect(finishedLabel('0:00')).toBe('Final');
  });

  it('pone el reloj en la etiqueta de un partido en juego', () => {
    expect(liveLabel('3.er cuarto · 5:00')).toBe('En juego · 3.er cuarto · 5:00');
    expect(liveLabel("67'")).toBe("En juego · 67'");
    expect(liveLabel('Descanso')).toBe('Descanso');
    expect(liveLabel(null)).toBe('En juego');
    expect(liveLabel('  ')).toBe('En juego');
    // Un código de final no es un reloj.
    expect(liveLabel('AET')).toBe('En juego');
  });

  it('falls back to the last round when everything has finished', () => {
    const list = roundsFromFixtures([
      fixture(1, { round: 'Jornada 1', finished: true }),
      fixture(2, { round: 'Jornada 2', finished: true }),
    ]);
    expect(list.current).toBe('Jornada 2');
    expect(roundsFromFixtures([])).toEqual({ rounds: [], current: null });
  });

  it('reads the rounds and the current one from the league summary', () => {
    const day = (label: string, current: boolean) => ({ label, current }) as MatchdayPoints;
    expect(roundsFromMatchdays([day('J1', false), day('J2', true), day('J3', false)])).toEqual({
      rounds: ['J1', 'J2', 'J3'],
      current: 'J2',
    });
  });

  it('keeps a valid selection and otherwise shows the current round', () => {
    const list = { rounds: ['J1', 'J2'], current: 'J2' };
    expect(resolveRound('J1', list)).toBe('J1');
    expect(resolveRound('J9', list)).toBe('J2');
    expect(resolveRound(null, { rounds: ['J1'], current: null })).toBe('J1');
    expect(resolveRound(null, { rounds: [], current: null })).toBeNull();
  });
});

describe('parseDraft', () => {
  it('only accepts an object', () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft('[1]')).toBeNull();
    expect(parseDraft('{"5":{"homeScore":"1","awayScore":"0","sign":"1"}}')).toEqual({
      5: pred('1', '0', '1'),
    });
    expect(() => parseDraft('{roto')).toThrow();
  });
});

describe('mergeDraftWithServer', () => {
  it('si se cambió después en otro dispositivo manda el servidor; lo propio ya enviado no cuenta', () => {
    const saved = (sign: '1' | 'X' | '2') => [fixture(1, { predSign: sign })];
    const first = editDraft({}, saved('1'), { 1: pred('', '', '2') });
    expect(mergeDraftWithServer(saved('1'), first).draft).toHaveProperty('1');
    expect(mergeDraftWithServer(saved('X'), first)).toMatchObject({ draft: {}, discarded: 0 });

    // El 2 pudo llegar aunque se perdiera la respuesta: lo elegido después sigue pendiente.
    const second = editDraft(first, saved('1'), { 1: pred('', '', 'X') });
    expect(mergeDraftWithServer(saved('2'), second).draft).toHaveProperty('1');
    // Los borradores de antes no lo recuerdan y siguen mandando.
    const old = editDraft({ 1: pred('', '', '2') }, saved('1'), { 1: pred('', '', 'X') });
    expect(mergeDraftWithServer(saved('1'), old).draft).toHaveProperty('1');
  });

  it('prefers the draft on open matches and the server on locked ones', () => {
    const fixtures = [
      fixture(1, { predHomeScore: 0, predAwayScore: 0, predSign: 'X' }),
      fixture(2, { locked: true, predHomeScore: 3, predAwayScore: 1, predSign: '1' }),
      fixture(3),
    ];
    const draft: Draft = { 1: pred('2', '1', '1'), 2: pred('0', '4', '2') };
    const { predictions, draft: kept } = mergeDraftWithServer(fixtures, draft);
    expect(predictions).toEqual({
      1: pred('2', '1', '1'),
      2: pred('3', '1', '1'),
      3: pred('', ''),
    });
    expect(kept).toEqual({ 1: pred('2', '1', '1') });
  });

  it('keeps the draft of matches that did not arrive (other rounds)', () => {
    const draft: Draft = { 1: pred('1', '1', 'X'), 99: pred('2', '0', '1') };
    const { draft: kept } = mergeDraftWithServer([fixture(1)], draft);
    expect(kept).toEqual(draft);
  });

  it('fills missing fields of an old draft entry', () => {
    const draft = { 1: { sign: '2' } } as unknown as Draft;
    expect(mergeDraftWithServer([fixture(1)], draft).predictions[1]).toEqual(pred('', '', '2'));
  });

  it('does not mutate the stored draft', () => {
    const draft: Draft = { 1: pred('1', '0', '1') };
    mergeDraftWithServer([fixture(1, { locked: true })], draft);
    expect(draft).toEqual({ 1: pred('1', '0', '1') });
  });
});

describe('editing a prediction', () => {
  it('keeps only the chosen sign and drops any previous score', () => {
    expect(withSign('1')).toEqual(pred('', '', '1'));
    expect(withSign('X')).toEqual(pred('', '', 'X'));
    expect(withSign('2')).toEqual(pred('', '', '2'));
  });
});

describe('buildSubmission', () => {
  const round = [fixture(1), fixture(2, { locked: true }), fixture(3)];

  it('sends the whole draft of the league except the matches known to be closed', () => {
    const draft: Draft = {
      1: pred('2', '1', '1'),
      2: pred('0', '0', 'X'),
      3: pred('', '', 'X'),
      99: pred('1', '0', '1'),
    };
    expect(buildSubmission(round, draft)).toEqual([
      { matchId: 1, homeScore: 2, awayScore: 1, sign: '1' },
      { matchId: 3, homeScore: null, awayScore: null, sign: 'X' },
      { matchId: 99, homeScore: 1, awayScore: 0, sign: '1' },
    ]);
  });

  it('leaves out half-filled scores and empty entries without holding back the rest', () => {
    const draft: Draft = { 1: pred('1', ''), 3: pred('', ''), 4: pred('', '', '2') };
    expect(buildSubmission(round, draft).map((item) => item.matchId)).toEqual([4]);
  });

  it('removes the saved matches from the draft', () => {
    expect(
      withoutSaved({ 1: pred('1', '0'), 3: pred('0', '0') }, [
        { matchId: 1, homeScore: 1, awayScore: 0, sign: null },
      ]),
    ).toEqual({ 3: pred('0', '0') });
  });

  it('keeps a match changed again while it was being saved', () => {
    expect(
      withoutSaved({ 1: pred('', '', 'X') }, [
        { matchId: 1, homeScore: null, awayScore: null, sign: '1' },
      ]),
    ).toEqual({ 1: pred('', '', 'X') });
  });
});

describe('filterFixtures', () => {
  it('lists matches ESPN marks live first in the upcoming tab, not those past kick-off', () => {
    const list = [
      fixture(1, { matchDate: '2030-05-02T20:00:00Z' }),
      fixture(2, { matchDate: '2030-05-01T20:00:00Z' }),
      fixture(3, { matchDate: '2030-05-03T20:00:00Z', status: 'LIVE' }),
      fixture(4, { matchDate: '2030-05-01T18:00:00Z', finished: true }),
    ];
    expect(filterFixtures(list, 'UPCOMING', {}, false).map((f) => f.matchId)).toEqual([3, 1, 2]);
  });

  const fixtures = [fixture(1), fixture(2, { finished: true, locked: true }), fixture(3)];
  const predictions: Draft = { 1: pred('1', '0', '1') };

  it('filters upcoming, pending and finished matches', () => {
    expect(filterFixtures(fixtures, 'UPCOMING', predictions, false).map((f) => f.matchId)).toEqual([
      1, 3,
    ]);
    expect(filterFixtures(fixtures, 'PENDING', predictions, false).map((f) => f.matchId)).toEqual([
      3,
    ]);
    expect(filterFixtures(fixtures, 'PENDING', predictions, true)).toEqual([]);
    expect(filterFixtures(fixtures, 'FINISHED', predictions, false).map((f) => f.matchId)).toEqual([
      2,
    ]);
  });
});

describe('formatMatchDate', () => {
  it('shows the fallback when the date is missing or invalid', () => {
    expect(formatMatchDate(null)).toBe('Fecha por confirmar');
    expect(formatMatchDate('no es una fecha')).toBe('Fecha por confirmar');
    expect(formatMatchDate(undefined, 'Sin fecha')).toBe('Sin fecha');
  });

  it('formats a valid date with weekday, day, month and time', () => {
    expect(formatMatchDate('2026-06-13T18:00:00Z')).toMatch(/^sáb, 13 jun, \d{2}:00$/);
  });
});

describe('survivorUsedTeams', () => {
  const pick = (round: string, teamId: number) => ({
    matchId: teamId,
    round,
    teamId,
    teamName: `Equipo ${teamId}`,
    teamLogo: null,
    result: 'PENDING' as const,
  });

  it('un equipo cuyo partido se canceló se puede volver a elegir', () => {
    const used = survivorUsedTeams(
      {
        eliminated: false,
        survived: 0,
        eliminatedRound: null,
        missed: false,
        picks: [{ ...pick('Jornada 1', 7), cancelled: true }, pick('Jornada 2', 8)],
      },
      'Jornada 3',
    );

    expect([...used.keys()]).toEqual([8]);
  });

  it('cuenta los equipos de otras jornadas, no el de la jornada abierta', () => {
    const used = survivorUsedTeams(
      {
        eliminated: false,
        survived: 1,
        eliminatedRound: null,
        missed: false,
        picks: [pick('Jornada 1', 7), pick('Jornada 2', 8)],
      },
      'Jornada 2',
    );

    expect([...used.entries()]).toEqual([[7, 'Jornada 1']]);
  });

  it('cuenta también lo elegido sin red, que manda sobre lo guardado', () => {
    const status = {
      eliminated: false,
      survived: 0,
      eliminatedRound: null,
      missed: false,
      picks: [pick('Jornada 1', 7)],
    };
    const first = { matchId: 7, round: 'Jornada 1', homeTeamId: 7, awayTeamId: 9, locked: false };
    // Sin nada en el borrador, un partido abierto ya pedido no tapa lo guardado.
    expect([...survivorUsedTeams(status, 'Jornada 2', [first as MatchdayFixture])]).toEqual([
      [7, 'Jornada 1'],
    ]);
    const used = (sign: '' | '1' | '2', locked = false) => [
      ...survivorUsedTeams(status, 'Jornada 2', [{ ...first, locked } as MatchdayFixture], {
        7: { homeScore: '', awayScore: '', sign },
      }).entries(),
    ];

    expect(used('2')).toEqual([[9, 'Jornada 1']]);
    expect(used('')).toEqual([]);
    expect(used('2', true)).toEqual([[7, 'Jornada 1']]);
  });

  it('sin estado no hay equipos usados', () => {
    expect(survivorUsedTeams(null, 'Jornada 1').size).toBe(0);
  });
});

describe('scoringDetailsText', () => {
  it('en la NFL y la NBA habla de ganador, no de signo 1X2', () => {
    expect(scoringDetailsText('Acierto de signo 1X2 (3 pts)', 'AMERICAN_FOOTBALL', true)).toBe(
      'Acertaste el ganador',
    );
    expect(scoringDetailsText('Sin acierto en signo (0 pts)', 'BASKETBALL', false)).toBe(
      'No acertaste el ganador',
    );
  });

  it('en el fútbol habla del signo, en claro y sin repetir los puntos', () => {
    expect(scoringDetailsText('Acierto de signo 1X2 (3 pts)', 'FOOTBALL', true)).toBe(
      'Acertaste el signo',
    );
    expect(scoringDetailsText('Sin acierto en signo (0 pts)', 'FOOTBALL', false)).toBe(
      'No acertaste el signo',
    );
  });

  it('deja los demás desgloses como vienen', () => {
    expect(scoringDetailsText('Resultado exacto 2-1 (5 pts)', 'LEAGUE_OF_LEGENDS', true)).toBe(
      'Resultado exacto 2-1 (5 pts)',
    );
    expect(scoringDetailsText(null, 'AMERICAN_FOOTBALL', true)).toBeNull();
  });

  it('en el marcador del fútbol dice qué se acertó, sin repetir los puntos', () => {
    const text = (details: string, scored = true) =>
      scoringDetailsText(details, 'FOOTBALL', scored);
    expect(text('Resultado exacto 2-1 (5 pts)')).toBe('Resultado exacto');
    expect(text('Acierto de signo 1X2 con diferencia de goles correcta (4 pts)')).toBe(
      'Acertaste el signo y la diferencia',
    );
    expect(text('Sin acierto en resultado ni signo (0 pts)', false)).toBe('No acertaste el signo');
  });
});

describe('rankingMatchday', () => {
  const md = (label: string, extra: Partial<MatchdayPoints> = {}): MatchdayPoints => ({
    label,
    date: null,
    finished: false,
    current: false,
    matchCount: 10,
    pointsByPrediction: {},
    ...extra,
  });

  it('sigue en la jornada terminada mientras nadie puntúa en la siguiente', () => {
    const days = [
      md('Jornada 12', { finished: true, pointsByPrediction: { 1: 6 } }),
      md('Jornada 13', { current: true, pointsByPrediction: { 1: 0, 2: 0 } }),
    ];
    expect(rankingMatchday(days)?.label).toBe('Jornada 12');
  });

  it('pasa a la nueva jornada en cuanto alguien suma un punto', () => {
    const days = [
      md('Jornada 12', { finished: true, pointsByPrediction: { 1: 6 } }),
      md('Jornada 13', { current: true, pointsByPrediction: { 1: 0, 2: 1 } }),
    ];
    expect(rankingMatchday(days)?.label).toBe('Jornada 13');
  });

  it('sin ninguna jornada con puntos, enseña la actual', () => {
    const days = [md('Jornada 1', { current: true }), md('Jornada 2')];
    expect(rankingMatchday(days)?.label).toBe('Jornada 1');
  });

  it('sin jornada marcada como actual, parte de la última', () => {
    const days = [md('GP Brasil', { finished: true }), md('GP Las Vegas')];
    expect(rankingMatchday(days)?.label).toBe('GP Brasil');
    expect(rankingMatchday([])).toBeNull();
  });
});

describe('closePastDeadline: la web cierra en el mismo segundo que el servidor', () => {
  // La misma hora con el desfase de Madrid antes y después del cambio de octubre.
  it.each([
    ['2026-10-24T21:00:00+02:00', '2026-10-24T19:00:00Z'],
    ['2026-10-25T21:00:00+01:00', '2026-10-25T20:00:00Z'],
    ['2026-10-25T02:30:00+02:00', '2026-10-25T00:30:00Z'],
    ['2026-10-25T02:30:00+01:00', '2026-10-25T01:30:00Z'],
  ])('%s', (lockAt, utc) => {
    const at = Date.parse(utc);
    const locked = (now: number | null, extra: Partial<MatchdayFixture> = {}) =>
      closePastDeadline([fixture(1, { lockAt, ...extra })], now)[0].locked;
    expect([at - 1000, at, at + 1000].map((now) => locked(now))).toEqual([false, true, true]);
    expect(locked(null)).toBe(false);
    expect(locked(at + 1000, { lockAt: null })).toBe(false);
    expect(locked(at - 1000, { locked: true })).toBe(true);
  });
});
