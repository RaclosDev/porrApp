import type {
  PokerAction,
  PokerLeagueData,
  PokerSeen,
  PokerSession,
} from '../../services/endpoints/poker';

/** Torneos abiertos; si el servidor aún no envía la lista, al menos el actual. */
export const openSessions = (data: PokerLeagueData | undefined) =>
  data?.upcoming ?? (data?.current ? [data.current] : []);

/** Cómo queda la liga con lo que el cambio va a dejar, pintado antes de que conteste el servidor. */
export type PokerPreview = (league: PokerLeagueData) => PokerLeagueData;

/** Envía un cambio de la mesa; con `preview`, la pantalla lo muestra ya y vuelve atrás si falla. */
export type PokerChange = (
  request: () => Promise<PokerLeagueData>,
  preview?: PokerPreview,
) => Promise<boolean>;

/**
 * Apuntarse o desapuntarse de un torneo que aún no ha empezado: la lista de confirmados y el bote. Con
 * la mesa ya en juego (llegar tarde, salir) el servidor recalcula más cosas, y la pantalla espera.
 * Es idempotente: aplicarlo sobre una liga que ya lo tiene no cambia nada.
 */
export const withAttendance =
  (sessionId: number, playerId: number, attending: boolean): PokerPreview =>
  (league) => {
    const name = league.players.find((player) => player.id === playerId)?.name;
    const apply = (session: PokerSession): PokerSession => {
      if (session.id !== sessionId || session.startedAt !== null) return session;
      const confirmed = session.entries.some((entry) => entry.playerId === playerId);
      if (confirmed === attending || (attending && name === undefined)) return session;
      return {
        ...session,
        entries: attending
          ? [...session.entries, { playerId, name: name ?? '', rebuys: 0, addOns: 0 }]
          : session.entries.filter((entry) => entry.playerId !== playerId),
        potCents: session.potCents + (attending ? 1 : -1) * session.settings.buyInCents,
      };
    };
    return {
      ...league,
      current: league.current && apply(league.current),
      upcoming: league.upcoming?.map(apply),
    };
  };

/** Aplica un cambio al torneo `sessionId` tanto en `current` como en `upcoming`. */
const onSession =
  (
    sessionId: number,
    edit: (session: PokerSession, league: PokerLeagueData) => PokerSession,
  ): PokerPreview =>
  (league) => {
    const apply = (session: PokerSession) =>
      session.id === sessionId ? edit(session, league) : session;
    return {
      ...league,
      current: league.current && apply(league.current),
      upcoming: league.upcoming?.map(apply),
    };
  };

/** Edición del organizador: fija las recompras y los add-ons de un jugador y recalcula el bote. */
export const withExtras = (
  sessionId: number,
  playerId: number,
  rebuys: number,
  addOns: number,
): PokerPreview =>
  onSession(sessionId, (session) => {
    const entry = session.entries.find((candidate) => candidate.playerId === playerId);
    if (!entry) return session;
    const { rebuy, addOn } = session.settings;
    return {
      ...session,
      entries: session.entries.map((candidate) =>
        candidate === entry ? { ...candidate, rebuys, addOns } : candidate,
      ),
      potCents:
        session.potCents +
        (rebuys - entry.rebuys) * (rebuy?.costCents ?? 0) +
        (addOns - entry.addOns) * (addOn?.costCents ?? 0),
    };
  });

/** Lo que deja una marca en un jugador que se veía como `seen`; el dinero de cada premio lo recalcula el servidor. */
export const withMark = (
  sessionId: number,
  playerId: number,
  action: PokerAction,
  seen: PokerSeen,
): PokerPreview => {
  const plus = (add: PokerAction, undo: PokerAction) =>
    Number(action === add) - Number(action === undo);
  const extras = withExtras(
    sessionId,
    playerId,
    seen.rebuys + plus('REBUY', 'UNDO_REBUY'),
    seen.addOns + plus('ADD_ON', 'UNDO_ADD_ON'),
  );
  // Quien ha caído y recompra vuelve a la mesa.
  const out =
    action === 'ELIMINATE' || (seen.out && action !== 'UNDO_ELIMINATION' && action !== 'REBUY');
  const place = onSession(sessionId, (session) =>
    session.eliminations.includes(playerId) === out
      ? session
      : {
          ...session,
          eliminations: out
            ? [...session.eliminations, playerId]
            : session.eliminations.filter((id) => id !== playerId),
        },
  );
  return (league) => place(extras(league));
};

/** Edición del organizador: el reloj va a otro nivel con el tiempo dicho, parado o en marcha como estaba. */
export const withClock = (sessionId: number, level: number, remainingMs: number): PokerPreview =>
  onSession(sessionId, (session, league) =>
    session.clock
      ? {
          ...session,
          clock: {
            level,
            remainingMs,
            endsAt: session.clock.endsAt === null ? null : league.serverNow + remainingMs,
          },
        }
      : session,
  );

/** Edición del organizador: quién ha caído y en qué orden. */
export const withEliminations = (sessionId: number, order: number[]): PokerPreview =>
  onSession(sessionId, (session) => ({ ...session, eliminations: order }));
