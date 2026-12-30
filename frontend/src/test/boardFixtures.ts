import type {
  BoardLeague,
  BoardMatch,
  BoardMatchSummary,
  BoardSheet,
  BoardRules,
} from '../services/endpoints/board';
import type { KeptForm, KeptForms, SheetForm } from '../components/board/sheet/sheetTypes';

/** Datos de mentira de la liga de juegos, compartidos por los tests de sus pantallas. */
const players = [
  { id: 11, name: 'Ana', linked: true, me: true, matches: 3 },
  { id: 12, name: 'Bea', linked: false, me: false, matches: 3 },
  { id: 13, name: 'Carlos', linked: false, me: false, matches: 2 },
];

export const names = new Map(players.map((player) => [player.id, player.name]));

export function summary(overrides: Partial<BoardMatchSummary> = {}): BoardMatchSummary {
  return {
    id: 501,
    gameId: 301,
    gameName: 'Chinchón',
    sheet: 'ROUND_POINTS',
    status: 'FINISHED',
    number: 1,
    playedOn: '2026-12-04',
    sides: [
      { id: 701, name: null, playerIds: [11], total: 13, placement: 1, leaguePoints: 3 },
      { id: 702, name: null, playerIds: [12], total: 33, placement: 2, leaguePoints: 1 },
    ],
    entries: 2,
    tournamentRound: null,
    startedAt: '2026-12-04T20:00:00Z',
    finishedAt: '2026-12-04T21:00:00Z',
    ...overrides,
  };
}

export function league(overrides: Partial<BoardLeague> = {}): BoardLeague {
  return {
    id: 9,
    name: 'Los viernes',
    joinCode: 'VIERNES',
    admin: true,
    myPlayerId: 11,
    players,
    games: [
      {
        id: 301,
        name: 'Chinchón',
        templateKey: 'chinchon',
        sheet: 'ROUND_POINTS',
        rules: { direction: 'LOW', target: 100, atTarget: 'OUT' },
        played: 2,
        lastPlayedAt: '2026-12-04T21:00:00Z',
      },
      {
        id: 302,
        name: 'Mus',
        templateKey: 'mus',
        sheet: 'SETS',
        rules: { teams: 'TEAMS', setPoints: 40, target: 3 },
        played: 0,
        lastPlayedAt: null,
      },
    ],
    playing: [summary({ id: 502, status: 'PLAYING', gameName: 'Mus', entries: 0 })],
    tonight: {
      id: 1,
      playedOn: '2026-12-04',
      title: null,
      scheduled: false,
      format: null,
      formatGameId: null,
      attendance: [],
      matches: [summary()],
    },
    upcoming: [
      {
        id: 2,
        playedOn: '2026-12-11',
        title: 'Noche de Catan',
        scheduled: true,
        format: null,
        formatGameId: null,
        attendance: [{ playerId: 12, answer: 'YES' }],
        matches: [],
      },
    ],
    leader: { playerId: 11, name: 'Ana', points: 3 },
    season: '2026',
    ...overrides,
  };
}

/** Una partida con dos o tres lados en la forma de apuntar que se pida. */
export function match(
  sheet: BoardSheet,
  rules: BoardRules = {},
  overrides: Partial<BoardMatch> = {},
): BoardMatch {
  const sides = [11, 12, 13].map((playerId, seat) => ({
    id: 701 + seat,
    seat,
    name: null,
    playerIds: [playerId],
    playerNames: [names.get(playerId)!],
    fields: {},
    placement: null,
    leaguePoints: null,
  }));
  return {
    id: 501,
    leagueId: 9,
    leagueName: 'Los viernes',
    nightId: 1,
    playedOn: '2026-12-04',
    number: 1,
    gameId: 301,
    gameName: 'Chinchón',
    sheet,
    rules,
    fields: {},
    status: 'PLAYING',
    version: 1,
    tournamentRound: null,
    sides,
    entries: [
      {
        id: 901,
        number: 1,
        set: sheet === 'SETS' ? 1 : null,
        note: null,
        values: sides.map((side, index) => ({
          sideId: side.id,
          points: index * 5,
          won: index === 0,
        })),
        createdAt: '2026-12-04T20:10:00Z',
      },
    ],
    state: {
      sides: sides.map((side, index) => ({
        sideId: side.id,
        total: index * 5,
        current: index,
        wins: index === 0 ? 1 : 0,
        eliminated: index === 2,
        toTarget: rules.target ? rules.target - index * 5 : null,
        placement: index + 1,
        extras: {},
      })),
      finished: false,
      reason: null,
      currentSet: sheet === 'SETS' ? 1 : null,
      leaderSideIds: [701],
      draw: false,
    },
    canEdit: true,
    canReopen: true,
    canDelete: true,
    watchToken: 'tok',
    startedAt: '2026-12-04T20:00:00Z',
    finishedAt: null,
    ...overrides,
  };
}

/** La misma partida ya terminada, con puestos y puntos de liga. */
export function finished(base: BoardMatch): BoardMatch {
  return {
    ...base,
    status: 'FINISHED',
    finishedAt: '2026-12-04T21:00:00Z',
    sides: base.sides.map((side, index) => ({
      ...side,
      placement: index + 1,
      leaguePoints: index === 0 ? 3 : index === 1 ? 1 : 0,
    })),
    state: { ...base.state, finished: true, reason: 'RESULT' },
  };
}

/** Lo escrito sin enviar, como lo guarda la página de la partida, pero en memoria. */
export function keptInMemory(): KeptForms {
  const forms: Partial<Record<SheetForm, KeptForm>> = {};
  return {
    read: (form) => forms[form],
    write: (form, text) => {
      if (text) forms[form] = JSON.parse(text) as KeptForm;
      else delete forms[form];
    },
  };
}
