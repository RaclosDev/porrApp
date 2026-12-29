import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { drawRanking } from '../../../components/leaderboard/rankingImage';
import type { LeaderboardRow } from '../../../hooks/useLeaderboard';

const texts: string[] = [];
const context = new Proxy({} as Record<string, unknown>, {
  get: (target, key: string) => {
    if (key === 'fillText') return (text: string) => texts.push(text);
    if (key === 'measureText') return (text: string) => ({ width: text.length * 10 });
    return key in target ? target[key] : () => {};
  },
  set: (target, key: string, value) => {
    target[key] = value;
    return true;
  },
});

const row = (id: number, name: string, total: number, rank: number) =>
  ({
    key: id,
    id,
    userId: id,
    name,
    avatarUrl: '',
    paid: true,
    rank,
    points: { total },
  }) as LeaderboardRow;
const draw = (rows: LeaderboardRow[]) =>
  drawRanking({
    rows,
    competitionName: 'LaLiga',
    leagueName: 'La Oficina',
    userId: 4,
    userName: 'Ana',
  });

beforeEach(() => {
  texts.length = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
});
afterEach(() => vi.restoreAllMocks());

it('pone los tres primeros puestos en cromos, con los empates juntos, y el resto en filas', async () => {
  await draw([
    row(1, 'Carlos', 150, 1),
    row(2, 'Elena', 120, 2),
    row(3, 'Jokin', 120, 2),
    row(4, 'Marta', 80, 3),
    row(5, 'Maximiliano Fernández de la Vega y Ruiz', 1, 4),
  ]);
  expect(texts).toEqual(expect.arrayContaining(['PORRA LALIGA', 'Clasificación: La Oficina']));
  expect(texts).toEqual(expect.arrayContaining(['CARLOS', '150 pts', '1.º', 'EMPATE', '120 pts']));
  // Los que empatan salen con su nombre y sus letras, no con las de «Empate».
  expect(texts.join('|')).toMatch(/Elena y Jokin/);
  expect(texts).toEqual(expect.arrayContaining(['El', 'Jo']));
  expect(texts).not.toContain('Em');
  // La fila larga se corta y conserva sus puntos en la misma línea.
  expect(texts).toContain('1 pt');
  expect(texts.find((text) => text.startsWith('Maximiliano'))).toMatch(/…$/);
});

it('sin puntos no hay podio, y una liga enorme no pasa del tope de Safari', async () => {
  const canvas = await draw(Array.from({ length: 400 }, (_, i) => row(i, `Jugador ${i}`, 0, 1)));
  expect(texts).not.toContain('1.º');
  expect(texts).toContain('Jugador 399');
  expect(canvas.width * canvas.height).toBeLessThanOrEqual(16_000_000);
});

it('un nombre largo sin espacios se parte y no se sale de su cromo', async () => {
  const name = 'Supercalifragilisticoespialidoso';
  await draw([row(1, name, 150, 1), row(2, 'Elena', 120, 2)]);
  const pieces = texts.filter((text) => text.length > 2 && name.toUpperCase().includes(text));
  expect(pieces.join('')).toBe(name.toUpperCase());
  // El primero mide 220 con 34 de margen, y cada letra de la prueba, 10.
  pieces.forEach((piece) => expect(piece.length * 10).toBeLessThanOrEqual(186));
});

it('un empate de muchos cuenta los que no caben, como en pantalla', async () => {
  await draw(Array.from({ length: 50 }, (_, i) => row(i, `P${i}`, 9, 1)));
  expect(texts).toContain('+48');
  expect(texts.join(' ')).toMatch(/P0, P1 y 48\s+más/);
  expect(texts.join(' ')).not.toContain('P2');
});
