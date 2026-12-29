import type { MatchdayPoints } from '../../../types/api';
import { displayRoundLabel } from '../../../utils/matchday';

const wholeEuros = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  trailingZeroDisplay: 'stripIfInteger',
} as Intl.NumberFormatOptions);

/** «40 €» o «2,67 €»: sin decimales cuando no hacen falta. */
export const money = (cents: number) => wholeEuros.format(cents / 100);

/** Cómo llama la liga a cada tanda de partidos: «jornada», «semana» (NFL, varias competiciones) o «velada». */
export function roundNoun(rounds: MatchdayPoints[], fightCard: boolean) {
  if (fightCard) return 'velada';
  return /^Semana \d/.test(rounds[0]?.label ?? '') ? 'semana' : 'jornada';
}

/** Todos los nombres de un empate: quien reparte el dinero necesita saber quiénes son. */
export const listNames = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;

const NUMBERED = /^(Jornada|Semana) (\d{1,3})$/;

/** «Jornadas 10–14», «Jornada 10» o, sin número, «Semana del 2 nov – Semana del 9 nov». */
export function periodTitle(labels: string[]): string {
  if (!labels.length) return 'Toda la competición';
  const [first, last] = [labels[0], labels[labels.length - 1]];
  if (first === last) return displayRoundLabel(first);
  const [a, b] = [NUMBERED.exec(first), NUMBERED.exec(last)];
  if (a && b && a[1] === b[1]) return `${a[1]}s ${a[2]}–${b[2]}`;
  return `${displayRoundLabel(first)} – ${displayRoundLabel(last)}`;
}

export const UNSAVED_PRIZES = 'Los cambios de los premios no se han guardado.';
