/** Liga de juegos de mesa: quedadas, partidas de juegos distintos, puntos de liga y ranking. */
import { request } from '../http';

/** Cómo se apunta un juego. */
export type BoardSheet =
  'WINNER' | 'ROUND_WINS' | 'ROUND_POINTS' | 'SETS' | 'FINAL' | 'VERSUS' | 'COOP';

/** Cómo reparte un juego los puntos de liga: tabla por puesto, por rivales superados, los del juego o a mano. */
type LeagueSystem = 'TABLE' | 'SIZE' | 'GAME' | 'MANUAL';

/** Variantes de una hoja que se apuntan de otra manera. */
export type BoardMode = 'ELIMINATION' | 'COUNTDOWN' | 'BIDS' | 'CATEGORIES' | 'CHIPS' | 'TIME';

/** Cómo se ordena el ranking: puntos, media por partida o las mejores noches de cada uno. */
export type RankingMode = 'TOTAL' | 'AVERAGE' | 'BEST';

export type FieldScope = 'MATCH' | 'PLAYER' | 'ROUND';
export type FieldType = 'TEXT' | 'NUMBER' | 'BOOL' | 'CHOICE';

/** Dato extra de un juego: no decide quién gana, pero da estadísticas. */
export interface BoardField {
  key: string;
  label: string;
  scope: FieldScope;
  type: FieldType;
  options?: string[] | null;
}

export interface BoardRules {
  direction?: 'HIGH' | 'LOW' | null;
  teams?: 'SOLO' | 'TEAMS' | 'FACTIONS' | null;
  target?: number | null;
  atTarget?: 'WIN' | 'ALONE' | 'OUT' | null;
  rounds?: number | null;
  setPoints?: number | null;
  leaguePoints?: number[] | null;
  drawPoints?: number | null;
  fields?: BoardField[] | null;
  leagueSystem?: LeagueSystem | null;
  /** Un punto de liga solo por jugar. */
  attendancePoint?: boolean | null;
  /** Por cuánto se multiplican los puntos de liga de este juego. */
  weight?: number | null;
  mode?: BoardMode | null;
  /** Con lo que empieza cada uno en una cuenta atrás. */
  start?: number | null;
}

interface BoardPlayer {
  id: number;
  name: string;
  linked: boolean;
  me: boolean;
  matches: number;
  /** Cuenta y foto de quien la tiene; los invitados salen con sus letras. */
  userId?: number | null;
  avatarUrl?: string | null;
}

export interface BoardGame {
  id: number;
  name: string;
  templateKey: string | null;
  sheet: BoardSheet;
  rules: BoardRules;
  /** Cambia con el juego; un servidor antiguo no la manda. */
  version?: number;
  played: number;
  lastPlayedAt: string | null;
}

export interface BoardSideSummary {
  id: number;
  name: string | null;
  playerIds: number[];
  total: number;
  placement: number | null;
  leaguePoints: number | null;
}

export interface BoardMatchSummary {
  id: number;
  gameId: number;
  gameName: string;
  sheet: BoardSheet;
  status: 'PLAYING' | 'FINISHED';
  number: number;
  playedOn: string | null;
  sides: BoardSideSummary[];
  entries: number;
  tournamentRound: number | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface BoardAttendance {
  playerId: number;
  answer: 'YES' | 'NO' | 'MAYBE';
}

export interface BoardNight {
  id: number;
  playedOn: string;
  title: string | null;
  scheduled: boolean;
  format: TournamentFormat | null;
  formatGameId: number | null;
  attendance: BoardAttendance[];
  matches: BoardMatchSummary[];
  /** Si puedo quitarla; un servidor antiguo no lo manda. */
  canDelete?: boolean;
  /** Si ya se ha terminado; un servidor antiguo no lo manda. */
  closed?: boolean;
  /** Lleva horas sin apuntes y se ha preguntado si siguen jugando. */
  asked?: boolean;
}

export interface BoardLeague {
  id: number;
  name: string;
  joinCode: string;
  admin: boolean;
  myPlayerId: number | null;
  players: BoardPlayer[];
  games: BoardGame[];
  playing: BoardMatchSummary[];
  tonight: BoardNight | null;
  upcoming: BoardNight[];
  leader: { playerId: number; name: string; points: number } | null;
  season: string;
  /** Torneos de días anteriores sin acabar; un servidor antiguo no los manda. */
  openTournaments?: { nightId: number; playedOn: string; gameName: string }[];
  /** Aún puedo decir qué jugador soy: no tengo ninguno, o solo el que se creó al entrar. */
  canSayWho?: boolean;
}

export interface BoardSummary {
  id: number;
  name: string;
  admin: boolean;
  players: number;
  matches: number;
  playing: number;
}

export interface BoardValue {
  sideId: number;
  points?: number | null;
  won?: boolean;
  extras?: Record<string, number> | null;
}

export interface BoardSide {
  id: number;
  seat: number;
  name: string | null;
  playerIds: number[];
  playerNames: string[];
  fields: Record<string, string>;
  placement: number | null;
  leaguePoints: number | null;
}

export interface BoardEntry {
  id: number;
  number: number;
  set: number | null;
  note: string | null;
  values: BoardValue[];
  createdAt: string;
}

interface BoardSideState {
  sideId: number;
  total: number;
  current: number;
  wins: number;
  eliminated: boolean;
  toTarget: number | null;
  placement: number;
  extras: Record<string, number>;
}

/** Lo que dicen las reglas: calculado en el servidor. */
interface BoardState {
  sides: BoardSideState[];
  finished: boolean;
  reason: 'TARGET' | 'LAST_STANDING' | 'ROUNDS' | 'RESULT' | null;
  currentSet: number | null;
  leaderSideIds: number[];
  draw: boolean;
}

export interface BoardMatch {
  id: number;
  leagueId: number;
  leagueName: string;
  nightId: number;
  playedOn: string | null;
  number: number;
  gameId: number;
  gameName: string;
  sheet: BoardSheet;
  rules: BoardRules;
  fields: Record<string, string>;
  status: 'PLAYING' | 'FINISHED';
  version: number;
  tournamentRound: number | null;
  sides: BoardSide[];
  entries: BoardEntry[];
  state: BoardState;
  canEdit: boolean;
  canReopen: boolean;
  canDelete: boolean;
  watchToken: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface BoardTemplate {
  key: string;
  name: string;
  category: string;
  aliases: string[];
  sheet: BoardSheet;
  rules: BoardRules;
  minPlayers: number;
  maxPlayers: number;
  hint?: string | null;
}

interface StandingRow {
  playerId: number;
  name: string;
  leaguePoints: number;
  played: number;
  wins: number;
  winRate: number;
  average: number;
  streak: number;
  /** En el ranking por media: si ha jugado lo bastante para entrar. */
  qualified: boolean;
}

export interface BoardStandings {
  season: string;
  seasons: string[];
  gameId: number | null;
  rows: StandingRow[];
  games: {
    gameId: number;
    name: string;
    played: number;
    leaderPlayerId: number | null;
    leaderName: string | null;
  }[];
  mode: RankingMode;
  /** Partidas que hacen falta para entrar en el ranking por media. */
  minPlayed: number;
}

interface NightScore {
  playerId: number;
  name: string;
  leaguePoints: number;
  wins: number;
  played: number;
}

export interface NightHistory {
  id: number;
  playedOn: string;
  title: string | null;
  format: TournamentFormat | null;
  matches: BoardMatchSummary[];
  scores: NightScore[];
}

export interface PlayerProfile {
  id: number;
  name: string;
  linked: boolean;
  played: number;
  wins: number;
  leaguePoints: number;
  bestStreak: number;
  streak: number;
  games: {
    gameId: number;
    name: string;
    played: number;
    wins: number;
    bestTotal: number | null;
  }[];
  rivals: { playerId: number; name: string; together: number; ahead: number; behind: number }[];
  fieldStats: {
    gameId: number;
    gameName: string;
    field: string;
    value: string;
    played: number;
    wins: number;
  }[];
  recent: BoardMatchSummary[];
}

export type TournamentFormat = 'SWISS' | 'LEAGUE' | 'KNOCKOUT';

export interface BoardTournament {
  nightId: number;
  format: TournamentFormat;
  gameId: number | null;
  gameName: string;
  round: number;
  roundOpen: boolean;
  finished: boolean;
  table: {
    playerId: number;
    name: string;
    points: number;
    played: number;
    wins: number;
    draws: number;
    losses: number;
    opponentsRate: number;
    scoreDiff: number;
    eliminated: boolean;
  }[];
  matches: BoardMatchSummary[];
}

const base = (leagueId: number | string) => `/board/${leagueId}`;

export const fetchBoardLeagues = () => request<BoardSummary[]>('/board');

export const fetchBoardLeague = (leagueId: number | string) => request<BoardLeague>(base(leagueId));

/** La clave hace que repetir la creación (doble toque, reintento) devuelva la misma liga. */
export const createBoardLeague = (name: string, creationKey: string, players: string[] = []) =>
  request<BoardLeague>('/board', {
    method: 'POST',
    json: { name, players, creationKey },
  });

export const fetchCatalog = (query = '') =>
  request<BoardTemplate[]>(`/board/catalog${query ? `?q=${encodeURIComponent(query)}` : ''}`);

// ---- Jugadores ----

export const addBoardPlayer = (leagueId: number, name: string) =>
  request<BoardLeague>(`${base(leagueId)}/players`, {
    method: 'POST',
    json: { name },
    fallbackError: 'No se pudo añadir el jugador',
  });

export const renameBoardPlayer = (leagueId: number, playerId: number, name: string) =>
  request<BoardLeague>(`${base(leagueId)}/players/${playerId}`, {
    method: 'PUT',
    json: { name },
    fallbackError: 'No se pudo cambiar el nombre',
  });

export const deleteBoardPlayer = (leagueId: number | string, playerId: number) =>
  request<BoardLeague>(`${base(leagueId)}/players/${playerId}`, {
    method: 'DELETE',
    fallbackError: 'No se pudo quitar el jugador',
  });

export const mergeBoardPlayer = (leagueId: number, playerId: number, intoPlayerId: number) =>
  request<BoardLeague>(`${base(leagueId)}/players/${playerId}/merge`, {
    method: 'POST',
    json: { intoPlayerId },
    fallbackError: 'No se pudieron juntar',
  });

export const claimBoardPlayer = (leagueId: number, playerId: number) =>
  request<BoardLeague>(`${base(leagueId)}/me`, {
    method: 'PUT',
    json: { playerId },
    fallbackError: 'No se pudo elegir el jugador',
  });

export const fetchPlayerProfile = (leagueId: number | string, playerId: number) =>
  request<PlayerProfile>(`${base(leagueId)}/players/${playerId}`);

// ---- Juegos ----

export interface GameDraft {
  name?: string;
  templateKey?: string;
  sheet?: BoardSheet;
  rules?: BoardRules;
  /** Al cambiarlo, el que se tenía delante: si ya es otro, el servidor responde 409 y no lo pisa. */
  expectedVersion?: number;
}

export const addBoardGame = (leagueId: number, draft: GameDraft) =>
  request<BoardGame>(`${base(leagueId)}/games`, {
    method: 'POST',
    json: draft,
    fallbackError: 'No se pudo añadir el juego',
  });

export const updateBoardGame = (leagueId: number, gameId: number, draft: GameDraft) =>
  request<BoardLeague>(`${base(leagueId)}/games/${gameId}`, {
    method: 'PUT',
    json: draft,
    fallbackError: 'No se pudo cambiar el juego',
  });

export const deleteBoardGame = (leagueId: number, gameId: number) =>
  request<BoardLeague>(`${base(leagueId)}/games/${gameId}`, {
    method: 'DELETE',
    fallbackError: 'No se pudo borrar el juego',
  });

// ---- Quedadas ----

export const scheduleNight = (leagueId: number, playedOn: string, title: string) =>
  request<BoardLeague>(`${base(leagueId)}/nights`, {
    method: 'POST',
    json: { playedOn, title },
    fallbackError: 'No se pudo programar la quedada',
  });

export const answerNight = (
  leagueId: number,
  nightId: number,
  playerId: number,
  answer: BoardAttendance['answer'],
) =>
  request<BoardLeague>(`${base(leagueId)}/nights/${nightId}/answer`, {
    method: 'PUT',
    json: { playerId, answer },
    fallbackError: 'No se pudo guardar la respuesta',
  });

export const deleteNight = (leagueId: number, nightId: number) =>
  request<BoardLeague>(`${base(leagueId)}/nights/${nightId}`, {
    method: 'DELETE',
    fallbackError: 'No se pudo quitar la quedada',
  });

export const closeNight = (leagueId: number, nightId: number) =>
  request<BoardLeague>(`${base(leagueId)}/nights/${nightId}/close`, {
    method: 'POST',
    fallbackError: 'No se pudo terminar la noche',
  });

export const continueNight = (leagueId: number, nightId: number) =>
  request<BoardLeague>(`${base(leagueId)}/nights/${nightId}/continue`, {
    method: 'POST',
    fallbackError: 'No se pudo guardar',
  });

// ---- Partidas ----

export const createMatch = (
  leagueId: number,
  draft: {
    gameId: number;
    sides: number[][];
    sideNames?: string[];
    fields?: Record<string, string>;
    /** Repetir la petición con la misma clave devuelve la partida ya creada. */
    clientRequestId?: string;
  },
) =>
  request<BoardMatch>(`${base(leagueId)}/matches`, {
    method: 'POST',
    json: draft,
    fallbackError: 'No se pudo empezar la partida',
  });

export const fetchMatch = (leagueId: number | string, matchId: number | string) =>
  request<BoardMatch>(`${base(leagueId)}/matches/${matchId}`);

export const fetchWatch = (token: string) =>
  request<{ match: BoardMatch }>(`/board/watch/${token}`);

/**
 * Toda escritura sobre una partida lleva la versión de la hoja que se tenía delante: si otro móvil la
 * ha cambiado entretanto, el servidor responde 409 en vez de pisar lo suyo.
 */
export interface EntryDraft {
  clientRequestId?: string;
  expectedVersion: number;
  note?: string;
  values: BoardValue[];
}

export const addEntry = (leagueId: number, matchId: number, draft: EntryDraft) =>
  request<BoardMatch>(`${base(leagueId)}/matches/${matchId}/entries`, {
    method: 'POST',
    json: draft,
    fallbackError: 'No se pudo apuntar',
  });

export const editEntry = (leagueId: number, matchId: number, entryId: number, draft: EntryDraft) =>
  request<BoardMatch>(`${base(leagueId)}/matches/${matchId}/entries/${entryId}`, {
    method: 'PUT',
    json: draft,
    fallbackError: 'No se pudo corregir',
  });

export const deleteEntry = (leagueId: number, matchId: number, entryId: number, version: number) =>
  request<BoardMatch>(
    `${base(leagueId)}/matches/${matchId}/entries/${entryId}?version=${version}`,
    {
      method: 'DELETE',
      fallbackError: 'No se pudo borrar',
    },
  );

export const setMatchFields = (
  leagueId: number,
  matchId: number,
  fields: {
    expectedVersion: number;
    fields?: Record<string, string>;
    sideFields?: Record<number, Record<string, string>>;
  },
) =>
  request<BoardMatch>(`${base(leagueId)}/matches/${matchId}/fields`, {
    method: 'PUT',
    json: fields,
    fallbackError: 'No se pudieron guardar los datos',
  });

export const regroupMatch = (
  leagueId: number,
  matchId: number,
  expectedVersion: number,
  sides: number[][],
  sideNames?: string[],
) =>
  request<BoardMatch>(`${base(leagueId)}/matches/${matchId}/sides`, {
    method: 'PUT',
    json: { sides, sideNames, expectedVersion },
    fallbackError: 'No se pudieron cambiar los equipos',
  });

export const finishMatch = (
  leagueId: number,
  matchId: number,
  expectedVersion: number,
  placements?: Record<number, number>,
  points?: Record<number, number>,
  winner?: number,
) =>
  request<BoardMatch>(`${base(leagueId)}/matches/${matchId}/finish`, {
    method: 'POST',
    json: {
      expectedVersion,
      ...(placements ? { placements } : {}),
      ...(points ? { points } : {}),
      ...(winner ? { winner } : {}),
    },
    fallbackError: 'No se pudo terminar la partida',
  });

export const reopenMatch = (leagueId: number, matchId: number) =>
  request<BoardMatch>(`${base(leagueId)}/matches/${matchId}/reopen`, {
    method: 'POST',
    fallbackError: 'No se pudo reabrir la partida',
  });

/** Repetida con la misma clave devuelve la revancha ya creada. */
export const rematch = (leagueId: number, matchId: number, clientRequestId: string) =>
  request<BoardMatch>(`${base(leagueId)}/matches/${matchId}/rematch`, {
    method: 'POST',
    json: { clientRequestId },
    fallbackError: 'No se pudo empezar la revancha',
  });

export const deleteMatch = (leagueId: number, matchId: number) =>
  request(`${base(leagueId)}/matches/${matchId}`, {
    method: 'DELETE',
    fallbackError: 'No se pudo quitar la partida',
  });

// ---- Ranking, historial y torneos ----

export const fetchStandings = (
  leagueId: number | string,
  gameId?: number | null,
  season?: string,
  mode?: RankingMode,
) => {
  const params = new URLSearchParams();
  if (mode && mode !== 'TOTAL') params.set('mode', mode);
  if (gameId) params.set('game', String(gameId));
  if (season) params.set('season', season);
  const query = params.toString();
  return request<BoardStandings>(`${base(leagueId)}/standings${query ? `?${query}` : ''}`);
};

export const fetchHistory = (leagueId: number | string, cursor?: string | null) =>
  request<{ nights: NightHistory[]; nextCursor: string | null }>(
    `${base(leagueId)}/history${cursor ? `?cursor=${cursor}` : ''}`,
  );

export const startTournament = (
  leagueId: number,
  draft: { format: TournamentFormat; gameId: number; playerIds: number[]; title?: string },
) =>
  request<BoardTournament>(`${base(leagueId)}/tournaments`, {
    method: 'POST',
    json: draft,
    fallbackError: 'No se pudo empezar el torneo',
  });

export const fetchTournament = (leagueId: number | string, nightId: number | string) =>
  request<BoardTournament>(`${base(leagueId)}/nights/${nightId}/tournament`);

export const cancelTournament = (leagueId: number, nightId: number) =>
  request(`${base(leagueId)}/nights/${nightId}/tournament`, {
    method: 'DELETE',
    fallbackError: 'No se pudo cancelar el torneo',
  });

/** Repetida con la misma ronda, ya emparejada, la devuelve sin emparejar otra. */
export const nextTournamentRound = (leagueId: number, nightId: number, round: number) =>
  request<BoardTournament>(`${base(leagueId)}/nights/${nightId}/tournament/next?round=${round}`, {
    method: 'POST',
    fallbackError: 'No se pudo emparejar la ronda',
  });
