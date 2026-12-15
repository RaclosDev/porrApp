import type { PokerLeagueData, PokerSession } from '../../services/endpoints/poker';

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
