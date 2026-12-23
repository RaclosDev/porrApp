/** Cómo se llama cada ronda: la UFC va por veladas; la NFL, la NBA y varias competiciones, por semanas. */
export const roundWord = (label: string | null | undefined, fightCard = false): string =>
  fightCard ? 'Velada' : /^Semana \d/.test(label ?? '') ? 'Semana' : 'Jornada';
