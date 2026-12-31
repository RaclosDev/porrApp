import type { BoardTemplate } from '../../services/endpoints/board';

export const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Palabras y números sueltos: «7flip» son «7» y «flip». */
const pieces = (value: string) => value.match(/[a-z]+|\d+/g) ?? [];

/** Letras que hay que cambiar, quitar, poner o intercambiar para ir de una palabra a otra. */
function typos(a: string, b: string): number {
  let older: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    older = last;
    last = row;
  }
  return last[b.length];
}

/** Erratas de lo escrito frente a una palabra, entera o a medio escribir. Las cortas y los números, exactos. */
function wordTypos(asked: string, word: string): number {
  if (word.startsWith(asked)) return 0;
  if (asked.length < 4 || /\d/.test(asked)) return Infinity;
  const found = Math.min(typos(asked, word), typos(asked, word.slice(0, asked.length)));
  return found <= (asked.length < 7 ? 1 : 2) ? found : Infinity;
}

const names = ({ name, aliases }: BoardTemplate) => [name, ...aliases].map(normalize);

/** Erratas para que lo buscado sea este juego; infinito si no se le parece. */
const templateTypos = (template: BoardTemplate, wanted: string) =>
  Math.min(
    ...names(template).map((value) => {
      const words = pieces(value);
      const apart = pieces(wanted).reduce(
        (sum, asked) => sum + Math.min(...words.map((word) => wordTypos(asked, word))),
        0,
      );
      return Math.min(apart, wordTypos(wanted.replaceAll(' ', ''), value.replaceAll(' ', '')));
    }),
  );

/**
 * Puntuación de un juego para lo buscado: nombre exacto, empieza por, contiene; los alias cuentan algo
 * menos. Da igual el orden de las palabras y si van juntas: «7flip» es «Flip 7».
 */
export function score(template: BoardTemplate, wanted: string): number {
  const one = (value: string) => {
    if (value === wanted) return 4;
    if (value.startsWith(wanted)) return 3;
    if (value.includes(` ${wanted}`)) return 2;
    if (value.replaceAll(' ', '').startsWith(wanted.replaceAll(' ', ''))) return 2;
    const words = pieces(value);
    const asked = pieces(wanted);
    if (asked.length > 1 && asked.every((piece) => words.some((word) => word.startsWith(piece))))
      return 2;
    return value.includes(wanted) ? 1 : 0;
  };
  const [name, ...aliases] = names(template).map(one);
  return Math.max(name, ...aliases.map((value) => value - 1));
}

/** Los juegos que encajan con lo buscado (ya normalizado) y, si no hay ninguno, los que se le parecen. */
export function searchGames(templates: BoardTemplate[], wanted: string): BoardTemplate[] {
  const best = (rank: (template: BoardTemplate) => number) =>
    templates
      .map((template) => ({ template, rank: rank(template) }))
      .filter((item) => item.rank > -Infinity && item.rank !== 0)
      .sort((a, b) => b.rank - a.rank)
      .slice(0, 20)
      .map((item) => item.template);
  const exact = best((template) => score(template, wanted));
  return exact.length > 0 ? exact : best((template) => -templateTypos(template, wanted));
}
