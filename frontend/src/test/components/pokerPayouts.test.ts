import { describe, expect, it } from 'vitest';
import {
  entryCount,
  equalSplit,
  pointsByEntries,
  prizePercents,
  sharesByEntries,
  icm,
  placePoints,
  pointsScale,
  floorToStep,
  roundToStep,
  suggestPayouts,
} from '../../components/poker/pokerPayouts';

describe('pokerPayouts', () => {
  it('reparte siempre 9 puntos según los puestos premiados', () => {
    expect(pointsScale(1)).toEqual([900]);
    expect(pointsScale(2)).toEqual([500, 400]);
    expect(pointsScale(4)).toEqual([500, 300, 100]);
  });

  it('valora las fichas con ICM y suma el premio completo', () => {
    const values = icm([20000, 10000], [2100, 900]);
    expect(values.map(Math.round)).toEqual([1700, 1300]);
    const three = icm([25000, 15000, 10000], [9500, 5700, 3800]);
    expect(three.reduce((sum, value) => sum + value, 0)).toBeCloseTo(19000);
    expect(three[0]).toBeGreaterThan(three[1]);
    expect(icm([0, 0], [100, 50])).toEqual([75, 75]);
    // Más de 31 jugadores, a partes iguales.
    icm(new Array<number>(33).fill(100), [3300]).forEach((value) => expect(value).toBeCloseTo(100));
    expect(icm([...new Array<number>(32).fill(0), 100], [500, 0])[32]).toBeCloseTo(500);
  });

  it('redondea sin pasarse del total y deja el resto de las partes iguales como sobrante', () => {
    expect(roundToStep([6333, 6333, 6334], 1000)).toEqual([6000, 6000, 7000]);
    expect(equalSplit(19000, 3, 1000)).toEqual([6000, 6000, 6000]);
    expect(floorToStep([7666.7, 7666.7, 7666.6], 100)).toEqual([7600, 7600, 7600]);
  });

  it('sugiere el pacto de los supervivientes y el premio de cada eliminado', () => {
    const standings = [
      { place: 1, playerId: 1, tied: [1], chips: 25000 },
      { place: 1, playerId: 2, tied: [2], chips: 15000 },
      { place: 3, playerId: 3, tied: [3] },
      { place: 4, playerId: 4, tied: [4] },
    ];
    const equal = suggestPayouts(standings, [10000, 6000, 4000], {
      step: 1000,
      money: 'EQUAL',
      points: 'EQUAL',
    });
    expect(equal).toEqual([
      { playerId: 1, prizeCents: 8000, points: 4 },
      { playerId: 2, prizeCents: 8000, points: 4 },
      { playerId: 3, prizeCents: 4000, points: 1 },
      { playerId: 4, prizeCents: 0, points: 0 },
    ]);
    const byChips = suggestPayouts(standings, [10000, 6000, 4000], {
      step: 1000,
      money: 'ICM',
      points: 'ICM',
    });
    // ICM redondea hacia abajo: los 1.000 que no llegan a un paso se quedan de sobrante.
    expect(byChips.map((row) => row.prizeCents)).toEqual([8000, 7000, 4000, 0]);
    expect(byChips[0].points + byChips[1].points).toBe(8);
    expect(byChips[0].points).toBeGreaterThan(byChips[1].points);
  });

  it('los empates sin pacto comparten lo de sus puestos', () => {
    const tied = suggestPayouts(
      [
        { place: 1, playerId: 1, tied: [1] },
        { place: 2, playerId: 2, tied: [2, 3] },
        { place: 2, playerId: 3, tied: [2, 3] },
      ],
      [5000, 3000, 1000],
      { step: 100, money: 'ICM', points: 'EQUAL' },
    );
    expect(tied.map((row) => [row.prizeCents, row.points])).toEqual([
      [5000, 5],
      [2000, 2],
      [2000, 2],
    ]);
  });

  it('las cantidades fijas se proponen al céntimo; solo se redondea lo que se divide', () => {
    const alone = [1, 2, 3, 4].map((place) => ({ place, playerId: place, tied: [place] }));
    const money = (
      standings: Parameters<typeof suggestPayouts>[0],
      prizes: number[],
      step: number,
      split: 'ICM' | 'EQUAL' = 'EQUAL',
    ) =>
      suggestPayouts(standings, prizes, {
        step,
        money: split,
        points: 'EQUAL',
        fixed: true,
      }).map((row) => row.prizeCents);
    expect(money(alone, [2250, 1000, 525], 100)).toEqual([2250, 1000, 525, 0]);
    expect(money(alone, [2500, 1500], 1000)).toEqual([2500, 1500, 0, 0]);
    // Empate en el 2.º: 15,25 entre dos, a 7 cada uno; el ganador no se lleva lo que sobra.
    const tied = alone.map((row) =>
      row.place === 2 || row.place === 3 ? { ...row, place: 2, tied: [2, 3] } : row,
    );
    expect(money(tied, [2250, 1000, 525], 100)).toEqual([2250, 700, 700, 0]);
    // Pacto de dos: se redondea lo suyo y el 3.º, ya eliminado, cobra lo fijado.
    const pact = alone.map((row) =>
      row.place <= 2 ? { ...row, place: 1, chips: 3000 - row.place * 1000 } : row,
    );
    expect(money(pact, [2250, 1000, 525], 100)).toEqual([1600, 1600, 525, 0]);
    // Con un redondeo grande, quien pacta no cobra menos que el siguiente.
    for (const split of ['EQUAL', 'ICM'] as const) {
      expect(money(pact, [1700, 1500, 1200], 1000, split)).toEqual([1500, 1500, 1200, 0]);
    }
  });

  it('usa los puntos elegidos por puesto y rellena con 0 los puestos sin puntos', () => {
    expect(placePoints(3)).toEqual([5, 3, 1]);
    expect(placePoints(2, [10, 6, 3])).toEqual([10, 6]);
    expect(placePoints(3, [10])).toEqual([10, 0, 0]);
    const payouts = suggestPayouts(
      [
        { place: 1, playerId: 1, tied: [1] },
        { place: 2, playerId: 2, tied: [2] },
      ],
      [7000, 3000],
      { step: 100, money: 'EQUAL', points: 'EQUAL', prizePoints: [12, 7] },
    );
    expect(payouts.map((payout) => payout.points)).toEqual([12, 7]);
  });

  it('cuenta como entrada cada inscripción, recompra y add-on', () => {
    expect(
      entryCount([
        { rebuys: 2, addOns: 1 },
        { rebuys: 0, addOns: 0 },
      ]),
    ).toBe(5);
  });

  it('según entradas cada puesto lleva un 45 % más y los puntos siguen el mismo reparto', () => {
    const [first, second, third] = sharesByEntries(3);
    expect(first / second).toBeCloseTo(1.45);
    expect(second / third).toBeCloseTo(1.45);
    expect(pointsByEntries(15, 3)).toEqual([7, 5, 3]);
    // Mesa de cuatro: el redondeo daba 2 y 2, y ganar valía lo mismo que quedar segundo.
    expect(pointsByEntries(4, 2)).toEqual([3, 1]);
    expect(pointsByEntries(5, 2)).toEqual([3, 2]);
  });

  it('suma a todos el punto por jugar', () => {
    const payouts = suggestPayouts(
      [
        { place: 1, playerId: 1, tied: [1] },
        { place: 2, playerId: 2, tied: [2] },
        { place: 3, playerId: 3, tied: [3] },
      ],
      [1400, 900],
      { step: 100, money: 'EQUAL', points: 'EQUAL', prizePoints: [4, 2], forPlaying: 1 },
    );
    expect(payouts.map((row) => row.points)).toEqual([5, 3, 1]);
    expect(payouts.map((row) => row.prizeCents)).toEqual([1400, 900, 0]);
  });
});

it('el porcentaje del premio según entradas es el del dinero que se reparte', () => {
  // Bote de 40 €: 24 y 16 son el 60 % y el 40 %, aunque el reparto exacto sea 59,2 y 40,8.
  expect(prizePercents([2400, 1600], 4000)).toEqual([60, 40]);
  expect(prizePercents([0, 0], 0)).toEqual([59, 41]);
});
