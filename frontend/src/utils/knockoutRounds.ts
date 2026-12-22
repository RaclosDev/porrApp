/** Rondas de cuadro de una competición oficial, de la primera a la final. */
export const TREE_ROUNDS = ['r32', 'r16', 'qf', 'sf', 'final'];

/** Todas las rondas eliminatorias, también el playoff de la UEFA. */
export const KNOCKOUT_ROUNDS = ['playoff', ...TREE_ROUNDS];
