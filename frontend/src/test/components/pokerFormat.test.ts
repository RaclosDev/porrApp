import { describe, expect, it } from 'vitest';
import {
  cutoffText,
  fullPrizes,
  levelHeading,
  noLeadingZero,
  playLevelNumber,
  pointsText,
  pokerHallOfFame,
  pokerStandings,
  pokerTitlesOf,
  settlements,
  standingLabel,
} from '../../components/poker/pokerFormat';
import type { BlindLevel, PokerSession } from '../../services/endpoints/poker';

type Result = PokerSession['results'][number];

const result = (playerId: number, name: string, place: number, paid: number, prize: number) =>
  ({ playerId, name, place, paidCents: paid, prizeCents: prize, rebuys: 0, addOns: 0 }) as Result;

const session = (id: number, results: Result[]) => ({ id, results }) as PokerSession;

describe('settlements', () => {
  it('salda con los pagos mínimos', () => {
    const payments = settlements([
      result(1, 'Ana', 1, 1000, 3000),
      result(2, 'Luis', 2, 1000, 500),
      result(3, 'Eva', 3, 1000, 0),
      result(4, 'Pau', 4, 1000, 500),
    ]);
    expect(payments.map(({ from, to, cents }) => [from, to, cents])).toEqual([
      ['Eva', 'Ana', 1000],
      ['Luis', 'Ana', 500],
      ['Pau', 'Ana', 500],
    ]);
  });

  it('lo que sobra del bote también se paga, al sobrante, para que cuadre', () => {
    const payments = settlements([result(1, 'Ana', 1, 1000, 1800), result(2, 'Luis', 2, 1000, 0)]);
    expect(payments.map(({ from, toId, cents }) => [from, toId, cents])).toEqual([
      ['Luis', 1, 800],
      ['Luis', null, 200],
    ]);
  });

  it('si se repartió más que el bote, enseña lo que queda sin cubrir', () => {
    const payments = settlements([result(1, 'Ana', 1, 1000, 3000), result(2, 'Luis', 2, 1000, 0)]);
    expect(payments.map(({ fromId, toId, cents }) => [fromId, toId, cents])).toEqual([
      [2, 1, 1000],
      [null, 1, 1000],
    ]);
  });

  it('no genera pagos si todos quedan a cero', () => {
    expect(settlements([result(1, 'Ana', 1, 0, 0), result(2, 'Luis', 2, 0, 0)])).toEqual([]);
  });
});

describe('el nombre de quien ha cambiado de apodo', () => {
  // Del más reciente al más antiguo, como llega el histórico.
  const history = [
    { ...session(2, [result(1, 'Anita', 1, 1000, 3000), result(2, 'Luisín', 2, 1000, 0)]) },
    { ...session(1, [result(1, 'Ana', 1, 1000, 3000), result(2, 'Luis', 2, 1000, 500)]) },
  ].map((one, index) => ({ ...one, date: index ? '2025-12-01' : '2026-12-01' }));
  const namesOf = (rows: { name: string }[]) => rows.map(({ name }) => name);

  it('es el de ahora en la liga o, si ya no está, el de su torneo más reciente', () => {
    expect(namesOf(pokerStandings(history, [{ id: 1, name: 'Ana B.' }]))).toEqual([
      'Ana B.',
      'Luisín',
    ]);
    expect(namesOf(pokerStandings(history))).toEqual(['Anita', 'Luisín']);
  });

  it('también en el Salón de la fama, aunque se mire un año anterior', () => {
    const holders = (season: number | null) =>
      new Set(
        pokerHallOfFame(history, { season, players: [{ id: 1, name: 'Ana B.' }] }).flatMap(
          ({ podium }) => namesOf(podium),
        ),
      );
    expect(holders(null)).toEqual(new Set(['Ana B.', 'Luisín']));
    expect(holders(2025)).toEqual(new Set(['Ana B.', 'Luisín']));
  });
});

describe('pokerStandings: rachas', () => {
  it('cuenta los podios seguidos hasta el último torneo y la mejor racha', () => {
    // El histórico llega del más reciente al más antiguo.
    const history = [
      session(3, [result(1, 'Ana', 2, 0, 0)]),
      session(2, [result(1, 'Ana', 5, 0, 0)]),
      session(1, [result(1, 'Ana', 1, 0, 0)]),
    ];
    // Orden cronológico: podio, fuera, podio → racha actual 1, mejor 1.
    const [row] = pokerStandings(history);
    expect(row.streak).toBe(1);
    expect(row.bestStreak).toBe(1);
    const longer = pokerStandings([session(4, [result(1, 'Ana', 3, 0, 0)]), ...history])[0];
    expect(longer.streak).toBe(2);
    expect(longer.bestStreak).toBe(2);
  });
});

describe('pokerStandings: empates', () => {
  it('quien empata en todo comparte puesto; el nombre solo ordena la lista', () => {
    const history = [
      session(1, [
        result(1, 'Zoe', 1, 0, 0),
        result(2, 'Ana', 1, 0, 0),
        result(3, 'Luis', 3, 0, 0),
      ]),
    ];
    expect(pokerStandings(history).map(({ name, rank }) => [name, rank])).toEqual([
      ['Ana', 1],
      ['Zoe', 1],
      ['Luis', 3],
    ]);
  });

  it('con los mismos puntos desempatan las victorias', () => {
    const history = [session(1, [result(1, 'Toto', 2, 0, 0), result(2, 'Raclos', 1, 0, 0)])];
    expect(pokerStandings(history).map(({ name, rank }) => [name, rank])).toEqual([
      ['Raclos', 1],
      ['Toto', 2],
    ]);
  });

  it('con los mismos puntos va delante quien ha jugado menos torneos', () => {
    const scored = (row: Result, points: number) => ({ ...row, points });
    const history = [
      session(1, [scored(result(1, 'Bea', 1, 0, 0), 6), scored(result(2, 'Ana', 2, 0, 0), 3)]),
      session(2, [scored(result(2, 'Ana', 1, 0, 0), 3)]),
    ];
    // Las dos suman 6 puntos y una victoria; Bea en un solo torneo.
    expect(pokerStandings(history).map(({ name, rank }) => [name, rank])).toEqual([
      ['Bea', 1],
      ['Ana', 2],
    ]);
  });
});

describe('fullPrizes: el sobrante cuenta en las estadísticas', () => {
  it('reparte lo que sobró en proporción a lo que se llevó cada uno', () => {
    const results = [
      result(1, 'Ana', 1, 2000, 7600),
      result(2, 'Luis', 1, 2000, 7600),
      result(3, 'Eva', 1, 2000, 7600),
    ];
    expect([...fullPrizes({ results, leftoverCents: 200 }).values()]).toEqual([7667, 7667, 7666]);
    const uneven = [
      result(1, 'Ana', 1, 0, 10000),
      result(2, 'Luis', 2, 0, 10000),
      result(3, 'Eva', 3, 0, 2500),
      result(4, 'Leo', 4, 0, 0),
    ];
    expect([...fullPrizes({ results: uneven, leftoverCents: 500 }).values()]).toEqual([
      10222, 10222, 2556, 0,
    ]);
  });

  it('no toca nada si no sobró o se repartió de más', () => {
    const results = [result(1, 'Ana', 1, 0, 5000), result(2, 'Luis', 2, 0, 0)];
    expect([...fullPrizes({ results, leftoverCents: -100 }).values()]).toEqual([5000, 0]);
    expect([...fullPrizes({ results }).values()]).toEqual([5000, 0]);
  });

  it('las estadísticas suman el bote entero y el dinero de los pagos sigue siendo el real', () => {
    const closed = {
      ...session(1, [result(1, 'Ana', 1, 1000, 1400), result(2, 'Luis', 2, 1000, 0)]),
      leftoverCents: 600,
    } as PokerSession;
    expect(pokerStandings([closed]).map((row) => [row.name, row.prizes])).toEqual([
      ['Ana', 2000],
      ['Luis', 0],
    ]);
    expect(settlements(closed.results)).toEqual([
      { fromId: 2, from: 'Luis', toId: 1, to: 'Ana', cents: 400 },
      { fromId: 2, from: 'Luis', toId: null, to: 'sobrante', cents: 600 },
    ]);
  });
});

describe('pokerStandings: puntos', () => {
  it('ordena por puntos de la liga antes que por victorias y suma decimales sin errores', () => {
    const scored = (row: Result, points: number) => ({ ...row, points });
    const rows = pokerStandings([
      session(2, [scored(result(2, 'Luis', 1, 0, 0), 4.5), scored(result(1, 'Ana', 2, 0, 0), 4.5)]),
      session(1, [scored(result(2, 'Luis', 3, 0, 0), 0.1), scored(result(1, 'Ana', 1, 0, 0), 0.2)]),
    ]);
    expect(rows.map((row) => [row.name, row.points])).toEqual([
      ['Ana', 4.7],
      ['Luis', 4.6],
    ]);
    expect(standingLabel({ points: 4.5, wins: 0, podiums: 2 })).toBe('4,5 puntos · 2 podios');
    expect(pointsText(2.25)).toBe('2,25');
  });

  it('quita el cero de delante al escribir detrás de él', () => {
    const input = document.createElement('input');
    input.type = 'number';
    input.value = '020';
    expect(noLeadingZero(input)).toBe(20);
    expect(input.value).toBe('20');
    input.value = '0';
    expect(noLeadingZero(input)).toBe(0);
    expect(input.value).toBe('0');
    input.value = '0.5';
    expect(noLeadingZero(input)).toBe(0.5);
    expect(input.value).toBe('0.5');
  });
});

describe('numeración de niveles: los descansos no cuentan', () => {
  const blinds = (big: number): BlindLevel => ({ small: big / 2, big, ante: 0, minutes: 20 });
  const pause: BlindLevel = { small: 0, big: 0, ante: 0, minutes: 10 };
  const levels = [blinds(100), blinds(200), pause, blinds(400), pause, blinds(800)];

  it('tras el nivel 2 y el descanso viene el nivel 3', () => {
    expect(levels.map((_, index) => levelHeading(levels, index))).toEqual([
      'Nivel 1',
      'Nivel 2',
      'Tras el nivel 2',
      'Nivel 3',
      'Tras el nivel 3',
      'Nivel 4',
    ]);
    expect(playLevelNumber(levels, 5)).toBe(4);
  });

  it('el corte de una compra extra se cuenta igual', () => {
    expect(cutoffText(levels, 1)).toBe('nivel 1');
    expect(cutoffText(levels, 2)).toBe('nivel 2 y el descanso');
    expect(cutoffText(levels, 3)).toBe('nivel 2 y el descanso');
    expect(cutoffText(levels, 4)).toBe('nivel 3 y el descanso');
    expect(cutoffText(levels, 6)).toBe('nivel 4');
  });
});

describe('pokerHallOfFame', () => {
  type Extra = Partial<Result> & { date?: string };
  const entry = (
    playerId: number,
    place: number,
    { paidCents = 1000, prizeCents = 0, rebuys = 0, addOns = 0 }: Extra = {},
  ) =>
    ({
      playerId,
      name: `J${playerId}`,
      place,
      paidCents,
      prizeCents,
      rebuys,
      addOns,
    }) as Result;
  const night = (id: number, date: string, results: Result[]) =>
    ({ id, date, results }) as PokerSession;
  const title = (titles: ReturnType<typeof pokerHallOfFame>, id: string) =>
    titles.find((candidate) => candidate.id === id);

  // Del más reciente al más antiguo, como llega del servidor.
  const history = [
    night(4, '2026-04-01', [
      entry(1, 1, { prizeCents: 3000, rebuys: 1 }),
      entry(2, 2, { prizeCents: 1000 }),
    ]),
    night(3, '2026-03-01', [
      entry(1, 3, { prizeCents: 500, rebuys: 2 }),
      entry(2, 1, { prizeCents: 3000, addOns: 1 }),
    ]),
    night(2, '2026-02-01', [
      entry(1, 1, { prizeCents: 2000 }),
      entry(2, 2, { prizeCents: 1000, rebuys: 1 }),
      entry(3, 3),
    ]),
    night(1, '2025-12-01', [
      entry(1, 2, { prizeCents: 1500 }),
      entry(2, 4),
      entry(3, 1, { prizeCents: 3000 }),
    ]),
  ];

  it('El Fijo cuenta torneos y desempata por quien ha jugado menos', () => {
    const fijo = title(pokerHallOfFame(history), 'fijo')!;
    expect(fijo.podium.map((e) => [e.playerId, e.value, e.rank])).toEqual(
      [
        [1, 4, 1],
        [2, 4, 1],
        [3, 2, 3],
      ].map(([id, v, r]) => [id, v, r]),
    );
  });

  it('El Capo y Medallero cuentan victorias y podios', () => {
    const titles = pokerHallOfFame(history);
    expect(title(titles, 'capo')!.podium.map((e) => [e.playerId, e.value])).toEqual([
      [1, 2],
      [3, 1],
      [2, 1],
    ]);
    expect(title(titles, 'medallero')!.podium[0]).toMatchObject({ playerId: 1, value: 4 });
  });

  it('Fénix, Bolsillo y Lázaro leen recompras, add-ons y podios tras recomprar', () => {
    const titles = pokerHallOfFame(history);
    expect(title(titles, 'fenix')!.podium[0]).toMatchObject({
      playerId: 1,
      value: 3,
      label: '3 recompras',
    });
    // Solo J2 tiene add-ons: un único candidato, así que el título se oculta.
    expect(title(titles, 'bolsillo')).toBeUndefined();
    expect(title(titles, 'lazaro')!.podium.map((e) => [e.playerId, e.value])).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });

  it('un título con menos de dos candidatos se oculta', () => {
    expect(title(pokerHallOfFame(history), 'burbuja')).toBeUndefined();
    expect(pokerHallOfFame([])).toEqual([]);
  });

  it('Tan cerca, tan lejos cuenta el primer puesto sin premio', () => {
    const bubble = [
      night(2, '2026-02-01', [entry(1, 1, { prizeCents: 1000 }), entry(2, 2), entry(3, 3)]),
      night(1, '2026-01-01', [entry(2, 1, { prizeCents: 1000 }), entry(3, 2), entry(1, 3)]),
    ];
    expect(
      title(pokerHallOfFame(bubble), 'burbuja')!.podium.map((e) => [e.playerId, e.value]),
    ).toEqual([
      [2, 1],
      [3, 1],
    ]);
  });

  it('La Banca suma el neto y El Pelotazo el mayor premio con su fecha', () => {
    const titles = pokerHallOfFame(history);
    expect(title(titles, 'banca')!.podium[0]).toMatchObject({ playerId: 1, value: 3000 });
    const pelotazo = title(titles, 'pelotazo')!;
    expect(pelotazo.podium[0].value).toBe(3000);
    expect(pelotazo.podium[0].label).toContain('·');
    // Empatan en 3000: J2 (4 torneos) y J3 (2) y J1 (4); J3 va primero por jugar menos.
    expect(pelotazo.podium.map((e) => [e.playerId, e.rank])).toEqual(
      [
        [3, 1],
        [1, 2],
        [2, 2],
      ].map(([id, r]) => [id, r]),
    );
  });

  it('En llamas y El Inevitable cuentan rachas en orden cronológico', () => {
    // Todos los podios cobran.
    const paid = (playerId: number, place: number) =>
      entry(playerId, place, place <= 3 ? { prizeCents: 1000 } : {});
    const streaks = [
      night(5, '2026-05-01', [paid(1, 2), paid(2, 1)]),
      night(4, '2026-04-01', [paid(1, 1), paid(2, 5), paid(3, 4)]),
      night(3, '2026-03-01', [paid(1, 3), paid(3, 1)]),
      night(2, '2026-02-01', [paid(1, 1), paid(2, 2)]),
      night(1, '2026-01-01', [paid(1, 2), paid(2, 1), paid(3, 3)]),
    ];
    const titles = pokerHallOfFame(streaks);
    expect(title(titles, 'llamas')!.podium[0]).toMatchObject({ playerId: 1, value: 5 });
    expect(title(titles, 'ironman')!.podium[0]).toMatchObject({ playerId: 1, value: 5 });
    // J2 faltó a una noche: su mejor racha es 2 (las dos primeras) o 2 (las dos últimas).
    expect(title(titles, 'ironman')!.podium.find((e) => e.playerId === 2)!.value).toBe(2);
  });

  it('un podio sin premio no cuenta para Medallero, En llamas ni Lázaro', () => {
    // Solo cobran los dos primeros: el tercero se queda sin premio y sin podio.
    const nights = [
      night(3, '2026-03-01', [
        entry(1, 1, { prizeCents: 3000 }),
        entry(2, 2, { prizeCents: 1000, rebuys: 1 }),
        entry(3, 3, { rebuys: 1 }),
      ]),
      night(2, '2026-02-01', [
        entry(2, 1, { prizeCents: 3000, rebuys: 1 }),
        entry(1, 2, { prizeCents: 1000 }),
        entry(3, 3, { rebuys: 1 }),
      ]),
      night(1, '2026-01-01', [
        entry(1, 1, { prizeCents: 3000, rebuys: 1 }),
        entry(2, 2, { prizeCents: 1000 }),
        entry(3, 3),
      ]),
    ];
    const titles = pokerHallOfFame(nights);
    const players = (id: string) => title(titles, id)!.podium.map((e) => [e.playerId, e.value]);
    // J3 quedó tercero las tres noches y no sale en ninguno.
    expect(players('medallero')).toEqual([
      [1, 3],
      [2, 3],
    ]);
    expect(players('llamas')).toEqual([
      [1, 3],
      [2, 3],
    ]);
    expect(players('lazaro')).toEqual([
      [2, 2],
      [1, 1],
    ]);
  });

  it('El Pupas cuenta las veces último, sin los mano a mano', () => {
    const nights = [
      // Mano a mano: el segundo no cuenta como último.
      night(4, '2026-04-01', [entry(1, 1, { prizeCents: 1000 }), entry(2, 2)]),
      night(3, '2026-03-01', [entry(1, 1, { prizeCents: 1000 }), entry(2, 2), entry(3, 3)]),
      night(2, '2026-02-01', [entry(3, 1, { prizeCents: 1000 }), entry(1, 2), entry(2, 3)]),
      night(1, '2026-01-01', [entry(2, 1, { prizeCents: 1000 }), entry(1, 2), entry(3, 3)]),
    ];
    const pupas = title(pokerHallOfFame(nights), 'pupas')!;
    expect(pupas.name).toBe('El Pupas');
    expect(pupas.podium.map((e) => [e.playerId, e.value, e.label])).toEqual([
      [3, 2, '2 veces'],
      [2, 1, '1 vez'],
    ]);
  });

  it('Warren Buffett exige 3 torneos y el 25 % de los de la liga', () => {
    // J1 jugó 2 veces y se llevó todo; J2 y J3 jugaron 3.
    const roi = [
      night(3, '2026-03-01', [
        entry(2, 1, { prizeCents: 2000 }),
        entry(3, 2, { prizeCents: 1500 }),
      ]),
      night(2, '2026-02-01', [
        entry(1, 1, { prizeCents: 9000 }),
        entry(2, 2, { prizeCents: 1000 }),
        entry(3, 3, { prizeCents: 1000 }),
      ]),
      night(1, '2026-01-01', [
        entry(1, 1, { prizeCents: 9000 }),
        entry(2, 3, { prizeCents: 500 }),
        entry(3, 2, { prizeCents: 1500 }),
      ]),
    ];
    const buffett = title(pokerHallOfFame(roi), 'buffett')!;
    expect(buffett.podium.map((e) => e.playerId)).toEqual([3, 2]);
    expect(buffett.podium[0].label).toBe('ROI +33 %');
  });

  it('con 20 torneos el mínimo sube al 25 %', () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      night(20 - index, `2026-01-${String(index + 1).padStart(2, '0')}`, [
        entry(1, 1, { prizeCents: 2000 }),
        entry(2, 2, { prizeCents: 1500 }),
        ...(index < 4 ? [entry(3, 3, { prizeCents: 5000 })] : []),
      ]),
    );
    // J3 jugó 4 de 20 (<5): no es candidato a Buffett.
    expect(title(pokerHallOfFame(many), 'buffett')!.podium.map((e) => e.playerId)).toEqual([1, 2]);
  });

  it('el filtro de temporada deja solo los torneos de ese año', () => {
    const season = pokerHallOfFame(history, { season: 2026 });
    expect(title(season, 'fijo')!.podium.find((e) => e.playerId === 2)!.value).toBe(3);
    expect(pokerHallOfFame(history, { season: 2025 })).not.toEqual(season);
    expect(pokerHallOfFame(history, { season: 2020 })).toEqual([]);
  });

  it('pokerTitlesOf devuelve los títulos que encabeza o comparte', () => {
    const titles = pokerHallOfFame(history);
    expect(pokerTitlesOf(titles, 1)).toContainEqual({ id: 'capo', name: 'El Capo' });
    expect(pokerTitlesOf(titles, 2)).toContainEqual({ id: 'fijo', name: 'El Fijo' });
    expect(pokerTitlesOf(titles, 99)).toEqual([]);
  });
});
