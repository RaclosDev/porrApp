import { request } from '../http';
import { trackEvent } from '../analytics';

export interface BlindLevel {
  minutes: number;
  small: number;
  big: number;
  ante: number;
}

export interface PokerExtra {
  costCents: number;
  chips: number;
  /** Máximo por jugador; null si no tiene límite. */
  limit: number | null;
  throughLevel: number;
}

export interface PokerSettings {
  buyInCents: number;
  startingChips: number;
  rebuy: PokerExtra | null;
  addOn: PokerExtra | null;
  prizeShares: number[];
  /** Cantidades fijas por puesto en céntimos; null o ausente si el reparto va por porcentajes. */
  prizeAmounts?: number[] | null;
  levels: BlindLevel[];
  /** Cómo se sugieren los puntos si los que siguen en la mesa pactan; por defecto, a partes iguales. */
  pactPoints?: PactPoints | null;
  /** Redondeo del dinero sugerido al cerrar, en céntimos; por defecto, 1 €. */
  roundingCents?: number | null;
  /** Puntos de liga enteros por puesto; null o ausente usa la escala de siempre (5-3-1). */
  prizePoints?: number[] | null;
  /**
   * Reparto según entradas: cuántos cobran y cuánto sale de las entradas (con recompras y add-ons) y
   * los puntos son uno por jugador más uno por entrada para los que cobran. Manda sobre el resto.
   */
  prizesByEntries?: boolean | null;
  /** El dinero se cambió a mano en un torneo según entradas: los puntos siguen yendo según entradas. */
  pointsByEntries?: boolean | null;
}

export type PactPoints = 'EQUAL' | 'ICM';

/** Lo que se lleva un jugador al cerrar: dinero en céntimos y puntos con hasta dos decimales. */
export interface PokerPayout {
  playerId: number;
  prizeCents: number;
  points: number;
}

interface PokerEntry {
  playerId: number;
  name: string;
  rebuys: number;
  addOns: number;
  /** En la mesa, las que contó antes de reabrirse el torneo. */
  finalChips?: number | null;
}

export interface BlindClock {
  level: number;
  endsAt: number | null;
  remainingMs: number;
}

interface FinalStack {
  playerId: number;
  chips: number;
}

interface PokerResult extends PokerEntry {
  place: number;
  paidCents: number;
  prizeCents: number;
  /** Puntos de la liga en este torneo; puede tener decimales si hubo pacto. */
  points?: number;
}

/** Dónde se juega un torneo: un nombre corto y, si se sabe, la dirección para el mapa. */
export interface PokerPlace {
  name: string;
  address?: string | null;
}

/** Una corrección a mano del organizador, que ve toda la liga. */
export interface PokerEdit {
  at: number;
  by: string;
  text: string;
}

export interface PokerSession {
  id: number;
  revision: number;
  date: string;
  /** Dónde se juega; null o ausente si no se ha dicho. */
  place?: PokerPlace | null;
  /** Hora de empezar («21:00»); null o ausente si no se ha dicho. */
  time?: string | null;
  startedAt: number | null;
  closedAt: number | null;
  settings: PokerSettings;
  entries: PokerEntry[];
  eliminations: number[];
  clock: BlindClock | null;
  potCents: number;
  prizes: number[];
  /** Puntos de liga de cada puesto, sin el de presentarse. */
  placePoints?: number[];
  results: PokerResult[];
  /** Bote menos lo repartido al cerrar; negativo si se repartió de más. */
  leftoverCents?: number;
  /** Correcciones a mano, de la más antigua a la más reciente. */
  edits?: PokerEdit[];
}

export interface PokerPlayer {
  id: number;
  name: string;
  guest: boolean;
  userId?: number | null;
  avatarUrl?: string | null;
  /** Su cuenta ya dijo quién es y la administración puede corregirlo. */
  separable?: boolean;
  /** Tiene cuenta, pero ya no está en la liga: se fue o lo expulsaron. */
  left?: boolean;
}

export type PokerPlanCode = 'FREE' | 'LIGA' | 'CLUB' | 'CUSTOM';

export interface PokerLeagueData {
  id: number;
  name: string;
  joinCode: string;
  owner: boolean;
  /** Creador o administrador: puede corregir y borrar torneos del histórico. */
  admin: boolean;
  /** Puede corregir a mano la mesa en juego (organizador por rol o administración). */
  editor?: boolean;
  /** Todos los miembros preparan, editan y dirigen los torneos (el histórico sigue en la administración). */
  everyoneOrganizes?: boolean;
  /** Plan de la liga; marca el tope de jugadores por torneo. */
  plan?: PokerPlanCode;
  maxEntries?: number;
  /** Cola de canciones en la TV: solo en las ligas que la tienen activada. */
  music?: boolean;
  myPlayerId: number | null;
  players: PokerPlayer[];
  /** El que está en juego o el más próximo; el mismo que encabeza `upcoming`. */
  current: PokerSession | null;
  /** Todos los torneos abiertos: primero el que está en juego y después por fecha. */
  upcoming?: PokerSession[];
  serverNow: number;
  /** Aún puedo decir qué invitado soy: mi jugador se creó al entrar y queda alguno que pueda ser. */
  canSayWho?: boolean;
  /** Solo al abrir inscripciones: cuál es el torneo que se acaba de abrir. */
  openedId?: number;
}

export type PokerAction =
  | 'START'
  | 'PAUSE'
  | 'RESUME'
  | 'NEXT_LEVEL'
  | 'REBUY'
  | 'ADD_ON'
  | 'UNDO_REBUY'
  | 'UNDO_ADD_ON'
  | 'ELIMINATE'
  | 'UNDO_ELIMINATION'
  | 'SET_PRIZES'
  | 'SET_EXTRAS'
  | 'SWAP_PLAYER'
  | 'SET_CLOCK'
  | 'SET_ELIMINATIONS'
  | 'CLOSE'
  | 'CANCEL';

/** Cómo se veía a un jugador al marcarlo: si ya no está así, el servidor rechaza la marca. */
export interface PokerSeen {
  rebuys: number;
  addOns: number;
  out: boolean;
}

/** Datos opcionales de una orden: fichas al cerrar o el nuevo reparto de premios. */
export interface PokerCommandExtra {
  /** Al deshacer una marca: cómo quedó el jugador con ella. Sin él, como esté en `session`. */
  seen?: PokerSeen;
  finalStacks?: FinalStack[];
  prizeShares?: number[];
  prizeAmounts?: number[];
  payouts?: PokerPayout[];
  /** SWAP_PLAYER: quién ocupa el sitio (de la liga) o el nombre de un invitado nuevo. */
  newPlayerId?: number;
  guestName?: string;
  /** SET_EXTRAS: recompras y add-ons que se fijan. */
  rebuys?: number;
  addOns?: number;
  /** SET_CLOCK: nivel (desde 0) y milisegundos que le quedan. */
  level?: number;
  remainingMs?: number;
  /** SET_ELIMINATIONS: quién ha caído, el primero en caer primero. */
  order?: number[];
}

export const fetchPokerLeague = (id: string) => request<PokerLeagueData>(`/poker/${id}`);

export const fetchPokerHistory = (id: string) => request<PokerSession[]>(`/poker/${id}/history`);

interface PokerResultEdit {
  playerId: number;
  /** Puesto en que queda; los empatados, el mismo. */
  place: number;
  rebuys: number;
  addOns: number;
  /** Con premio y puntos se fijan a mano; sin ellos se calculan por el puesto. */
  prizeCents?: number;
  points?: number;
}

/** Corrección completa de un torneo cerrado: lo que llegue sin precio se queda como estaba. */
export interface PokerResultsEdit {
  date: string;
  standings: PokerResultEdit[];
  buyInCents?: number;
  rebuyCostCents?: number;
  addOnCostCents?: number;
  /** Quita las fichas finales: los que seguían en la mesa quedan como en un pacto sin contarlas. */
  clearChips?: boolean;
}

export const editPokerResult = (id: number, session: PokerSession, edit: PokerResultsEdit) =>
  request<PokerSession[]>(`/poker/${id}/history/${session.id}`, {
    method: 'PUT',
    json: { ...edit, revision: session.revision },
  });

export const deletePokerResult = (id: number, sessionId: number) =>
  request<PokerSession[]>(`/poker/${id}/history/${sessionId}`, { method: 'DELETE' });

export const createPokerLeague = (name: string, creationKey: string) =>
  request<PokerLeagueData>('/poker', { method: 'POST', json: { name, creationKey } }).then(
    (data) => {
      trackEvent('crear_mesa_poker');
      return data;
    },
  );

export const setPokerOrganizing = (id: number, everyoneOrganizes: boolean) =>
  request<PokerLeagueData>(`/poker/${id}/organizing`, {
    method: 'PUT',
    json: { everyoneOrganizes },
  });

export const addPokerGuest = (id: number, sessionId: number, name: string) =>
  request<PokerLeagueData>(`/poker/${id}/sessions/${sessionId}/guests`, {
    method: 'POST',
    json: { name },
  });

/** Quita a un invitado sin cuenta; el histórico conserva su nombre. */
export const removePokerGuest = (id: number, playerId: number) =>
  request<PokerLeagueData>(`/poker/${id}/players/${playerId}`, { method: 'DELETE' });

/** Digo qué invitado era yo; con mi propio jugador, que soy nuevo. */
export const claimPokerPlayer = (id: number, playerId: number) =>
  request<PokerLeagueData>(`/poker/${id}/me`, { method: 'PUT', json: { playerId } });

/** Separa a un jugador de su cuenta: el invitado recupera sus torneos y la cuenta, los suyos. */
export const separatePokerPlayer = (id: number, playerId: number) =>
  request<PokerLeagueData>(`/poker/${id}/players/${playerId}/account`, { method: 'DELETE' });

export const savePokerSession = (
  id: number,
  date: string,
  settings: PokerSettings,
  session?: PokerSession,
  place: PokerPlace | null = null,
  time: string | null = null,
  /** Al abrir uno nuevo: la misma al repetir el envío, para que no salgan dos. */
  creationKey?: string,
) =>
  request<PokerLeagueData>(
    session ? `/poker/${id}/sessions/${session.id}` : `/poker/${id}/sessions`,
    {
      method: session ? 'PUT' : 'POST',
      json: {
        date,
        settings,
        place,
        time,
        ...(session ? { revision: session.revision } : { creationKey }),
      },
    },
  );

export const setPokerAttendance = (
  id: number,
  sessionId: number,
  attending: boolean,
  playerId?: number,
) =>
  request<PokerLeagueData>(`/poker/${id}/sessions/${sessionId}/attendance`, {
    method: 'PUT',
    json: { attending, playerId },
  });

/** Lo que apunta cualquiera de un jugador: vale si ese jugador sigue como se veía, cambie lo que cambie el resto. */
export const PLAYER_MARKS: ReadonlySet<PokerAction> = new Set<PokerAction>([
  'REBUY',
  'ADD_ON',
  'UNDO_REBUY',
  'UNDO_ADD_ON',
  'ELIMINATE',
  'UNDO_ELIMINATION',
]);

export function seenOf(
  session: PokerSession,
  action: PokerAction,
  playerId?: number,
): PokerSeen | undefined {
  if (!PLAYER_MARKS.has(action)) return undefined;
  const entry = session.entries.find((candidate) => candidate.playerId === playerId);
  return (
    entry && {
      rebuys: entry.rebuys,
      addOns: entry.addOns,
      out: session.eliminations.includes(entry.playerId),
    }
  );
}

export const pokerCommand = (
  id: number,
  session: PokerSession,
  action: PokerAction,
  playerId?: number,
  extra: PokerCommandExtra = {},
) =>
  request<PokerLeagueData>(`/poker/${id}/sessions/${session.id}/commands`, {
    method: 'POST',
    json: {
      action,
      revision: session.revision,
      playerId,
      seen: seenOf(session, action, playerId),
      ...extra,
    },
  });

/** Reabre el último torneo cerrado (durante las 24 horas siguientes al cierre). */
export const reopenPokerSession = (id: number, session: PokerSession) =>
  request<PokerLeagueData>(`/poker/${id}/history/${session.id}/reopen`, {
    method: 'POST',
    json: { revision: session.revision },
  });
