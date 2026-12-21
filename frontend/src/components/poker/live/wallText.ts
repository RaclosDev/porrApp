import type { BlindLevel } from '../../../services/endpoints/poker';
import { chips } from '../pokerFormat';

/** Las ciegas en trozos que no se parten: el par «pequeña / grande» y, aparte, el ante. */
export function blindParts(level: BlindLevel): string[] {
  if (level.big === 0) return ['Descanso'];
  const pair = `${chips(level.small)} / ${chips(level.big)}`;
  return level.ante ? [pair, `· ante ${chips(level.ante)}`] : [pair];
}

export function blinds(level: BlindLevel) {
  return blindParts(level).join(' ');
}

/** Ancho de un texto en caracteres de cifra: las letras de la letra de cartel son algo más anchas. */
export function wallChars(...texts: string[]) {
  return Math.max(...texts.map((text) => text.length + (text.match(/\p{L}/gu)?.length ?? 0) * 0.2));
}
