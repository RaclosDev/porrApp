import { expect, it } from 'vitest';
import type { CustomPair } from '../../utils/customBracket';
import { keepClosed } from '../../utils/customBracketPrediction';

const EIGHT: CustomPair[] = [
  ['Uno', 'Dos'],
  ['Tres', 'Cuatro'],
  ['Cinco', 'Seis'],
  ['Siete', 'Ocho'],
];
const SAVED = [['Uno', 'Tres', 'Cinco', 'Siete'], ['Uno', 'Cinco'], ['Uno']];
const keep = (picks: string[][], closed: string[], firstRound = EIGHT, customRounds = SAVED) =>
  keepClosed({
    firstRound,
    picks,
    groups: {},
    saved: { customRounds },
    base: { customRounds },
    pickLocked: (round, tie) => closed.includes(`${round}.${tie}`),
    groupLocked: () => false,
  })?.picks;

it('sin cambios en lo cerrado no toca nada', () => {
  expect(keep([['Dos', 'Tres', 'Cinco', 'Siete'], ['', 'Cinco'], ['']], ['0.1'])).toBeUndefined();
});

it('repone el cruce cerrado y su camino; lo cambiado en la otra mitad sigue', () => {
  expect(keep([['Dos', 'Tres', 'Cinco', 'Ocho'], ['Dos', 'Ocho'], ['Dos']], ['0.0'])).toEqual([
    ['Uno', 'Tres', 'Cinco', 'Ocho'],
    ['Uno', 'Ocho'],
    ['Uno'],
  ]);
});

it('una semifinal cerrada recupera también al equipo en su cuarto', () => {
  expect(keep([['Dos', 'Tres', 'Cinco', 'Siete'], ['Tres', 'Siete'], ['Siete']], ['1.0'])).toEqual([
    ['Uno', 'Tres', 'Cinco', 'Siete'],
    ['Uno', 'Siete'],
    ['Siete'],
  ]);
});

it('si ni lo elegido ni lo guardado llegan a un cruce, queda por elegir', () => {
  const saved = [['Uno', 'Tres', 'Cinco', 'Siete'], ['Tres', 'Cinco'], ['Tres']];
  expect(
    keep([['Dos', 'Cuatro', 'Cinco', 'Siete'], ['Dos', 'Cinco'], ['Cinco']], ['0.0'], EIGHT, saved),
  ).toEqual([['Uno', 'Cuatro', 'Cinco', 'Siete'], ['', 'Cinco'], ['Cinco']]);
});

it('quien pasa por descanso sigue llegando a la final aunque su hueco esté vacío', () => {
  const saved = [['Uno', 'Tres', 'Cinco'], ['Uno', 'Cinco'], ['Cinco']];
  expect(
    keep([['Dos', 'Tres', 'Seis'], ['Dos', ''], ['Seis']], ['0.0'], EIGHT.slice(0, 3), saved),
  ).toEqual([['Uno', 'Tres', 'Seis'], ['Uno', ''], ['Seis']]);
});

it('un grupo empezado vuelve a lo guardado o se queda vacío', () => {
  const kept = keepClosed({
    firstRound: [],
    picks: [],
    groups: { A: ['A2', 'A1'], B: ['B2', 'B1'], C: ['C2', 'C1'] },
    saved: { groups: { A: ['A1', 'A2'] } },
    base: {},
    pickLocked: () => false,
    groupLocked: (group) => group !== 'C',
  });
  expect(kept?.groups).toEqual({ A: ['A1', 'A2'], C: ['C2', 'C1'] });
});

it('el descanso que venía lleno pasa a quien llega ahora', () => {
  const saved = [['Uno', 'Tres', 'Cinco'], ['Uno', 'Cinco'], ['Cinco']];
  expect(
    keep([['Uno', 'Tres', 'Seis'], ['Uno', 'Seis'], ['Seis']], ['0.2'], EIGHT.slice(0, 3), saved),
  ).toEqual(saved);
});

it('distingue lo cambiado aquí de lo que cambió otro dispositivo', () => {
  const touched = (picks: string[][]) =>
    keepClosed({
      firstRound: EIGHT,
      picks,
      groups: {},
      saved: { customRounds: [['Dos', 'Tres', 'Cinco', 'Siete'], ['Dos', 'Cinco'], ['Dos']] },
      base: { customRounds: SAVED },
      pickLocked: (round, tie) => round === 0 && tie === 0,
      groupLocked: () => false,
    })?.touched;
  expect(touched([['Uno', 'Tres', 'Cinco', 'Ocho'], ['Uno', 'Cinco'], ['Uno']])).toBe(false);
  expect(touched([['', 'Tres', 'Cinco', 'Ocho'], ['', 'Cinco'], ['']])).toBe(true);
});
