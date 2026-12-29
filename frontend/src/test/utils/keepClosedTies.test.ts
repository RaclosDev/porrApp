import { expect, it } from 'vitest';
import { keepClosedTies } from '../../utils/knockoutDraw';

const tie = (home: string, away: string) => ({ home, away, winner: null, matchIds: [] });
const ROUNDS = [
  {
    round: 'r16',
    drawn: true,
    expectedTies: 2,
    bestOf: 7,
    ties: [tie('Cavaliers', 'Heat'), tie('Thunder', 'Grizzlies')],
  },
];
const closed = (_: number, index: number) => index === 0;
const EMPTY = '[[],[]]';

it('repone el ganador y los partidos de lo empezado y deja lo demás', () => {
  const saved = { customRounds: [['Heat', null]], customSeriesGames: [[6, null]] };
  const chosen = { picks: [['Heat', 'Thunder']], games: [[5, 4]] };
  expect(
    keepClosedTies(
      ROUNDS,
      closed,
      chosen,
      JSON.stringify([saved.customRounds, saved.customSeriesGames]),
      saved,
    ),
  ).toEqual({ picks: [['Heat', 'Thunder']], games: [[6, 4]], touched: true, lost: false });
});

it('sin nada guardado queda sin elegir, y se sabe que se ha perdido', () => {
  const chosen = { picks: [['Heat', 'Thunder']], games: [[null, null]] };
  expect(keepClosedTies(ROUNDS, closed, chosen, EMPTY, null)).toMatchObject({
    picks: [[null, 'Thunder']],
    touched: true,
    lost: true,
  });
});

it('lo que cambió otro dispositivo se toma sin decir nada; sin cambios, nada', () => {
  const saved = { customRounds: [['Heat', null]] };
  const chosen = { picks: [[null, 'Thunder']], games: [[null, null]] };
  expect(keepClosedTies(ROUNDS, closed, chosen, EMPTY, saved)).toMatchObject({
    picks: [['Heat', 'Thunder']],
    touched: false,
    lost: false,
  });
  expect(keepClosedTies(ROUNDS, closed, chosen, EMPTY, null)).toBeNull();
});
