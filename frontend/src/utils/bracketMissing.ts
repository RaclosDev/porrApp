import type { PredictionData } from '../types/api';

type Bracket = Pick<
  PredictionData,
  'r32' | 'r16' | 'qf' | 'sf' | 'final' | 'champion' | 'thirdPlaceMatch' | 'thirdPlaceWinner'
>;

/** Lo que falta por elegir en el cuadro de un torneo: «Faltan 3 cruces y el campeón». Vacío si nada. */
export function missingBracketPicks(
  data: Bracket,
  thirdPlace = Boolean(data.thirdPlaceMatch),
): string {
  // Cada hueco vacío de una ronda es un cruce sin ganador de la anterior; la primera ya viene dada.
  const rounds = [data.r32, data.r16, data.qf, data.sf].filter((round) => round?.length);
  const slots = [
    ...rounds.slice(1).flat(2),
    ...(rounds.length ? (data.final ?? [null, null]) : []),
  ];
  const open = slots.filter((team) => !team).length;
  const third = thirdPlace && !data.thirdPlaceWinner;
  // Va plegado bajo la final: si es el único cruce que falta, se dice cuál es.
  const ties = open && third ? open + 1 : open;
  const parts = [
    ties > 0 && `${ties} ${ties === 1 ? 'cruce' : 'cruces'}`,
    !open && third && 'el tercer puesto',
    !data.champion && 'el campeón',
  ].filter(Boolean);
  if (!parts.length) return '';
  return `${parts.length === 1 && ties < 2 ? 'Falta' : 'Faltan'} ${parts.join(' y ')}`;
}
