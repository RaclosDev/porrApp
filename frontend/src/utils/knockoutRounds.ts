/** Rondas de cuadro de una competición oficial, de la primera a la final. */
export const TREE_ROUNDS = ['r32', 'r16', 'qf', 'sf', 'final'];

/** Cruce con sus dos equipos y sin decidir en el que aún no se ha elegido a ninguno. */
export const isUnpickedTie = (
  tie: { home: string | null; away: string | null; winner: string | null },
  pick: string | null | undefined,
) =>
  Boolean(
    tie.home && tie.away && !tie.winner && !(pick && (pick === tie.home || pick === tie.away)),
  );

/** Todas las rondas eliminatorias, también el playoff de la UEFA. */
export const KNOCKOUT_ROUNDS = ['playoff', ...TREE_ROUNDS];
