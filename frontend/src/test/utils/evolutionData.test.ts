import { describe, it, expect } from 'vitest';
import {
  asCustomBracket,
  buildEvolution,
  buildStages,
} from '../../components/evolution/evolutionData';
import type { LeaderboardRow } from '../../hooks/useLeaderboard';
import type { KnockoutRound } from '../../services/api';
import type { Match } from '../../types/api';

const row = (key: number, name: string, points: Record<string, number>): LeaderboardRow =>
  ({
    key,
    id: key,
    userId: key,
    name,
    predictionName: '',
    avatarUrl: '',
    points: { total: 0, matchday: 0, log: [], ...points },
    matchdayPoints: 0,
    paid: true,
    thirdPlaceMatch: null,
    thirdPlaceWinner: null,
  }) as unknown as LeaderboardRow;

describe('evolutionData', () => {
  const results = [
    row(1, 'Ana', { r1: 10, r32: 5, total: 15 }),
    row(2, 'Luis', { r1: 12, r32: 0, total: 12 }),
  ];

  it('termina el eje por rondas en la última ronda con puntos', () => {
    const stages = buildStages('rounds', results, []);
    expect(stages.map((s) => s.key)).toEqual(['r1', 'r32']);
  });

  it('acumula puntos y calcula la posición en cada ronda', () => {
    const stages = buildStages('rounds', results, []);
    const { users } = buildEvolution(results, 'Ana', 'rounds', stages, {});
    const ana = users.find((u) => u.name === 'Ana');
    const luis = users.find((u) => u.name === 'Luis');

    expect(ana?.pointsEvolution).toEqual([10, 15]);
    expect(luis?.pointsEvolution).toEqual([12, 12]);
    expect(ana?.rankEvolution).toEqual([2, 1]);
    expect(ana?.isMe).toBe(true);
  });

  describe('torneo que empieza en octavos y no juega el tercer puesto', () => {
    const euro = { firstRound: 'r16', thirdPlaceMatch: false } as const;
    const euroResults = [
      row(1, 'Ana', { r1: 10, r16: 30, qf: 40, sf: 0, finals: 200, total: 280 }),
      row(2, 'Luis', { r1: 12, r16: 0, qf: 0, sf: 60, finals: 0, total: 72 }),
    ];
    /** Los 15 partidos de sus eliminatorias, en orden: 8 de octavos, 4 de cuartos, 2 semis y la final. */
    const knockouts = (played: number): Match[] =>
      Array.from({ length: 15 }, (_, index) => ({
        id: index + 1,
        home: `Local ${index}`,
        away: `Visitante ${index}`,
        round: index < 8 ? 'r16' : index < 12 ? 'qf' : index < 14 ? 'sf' : 'final',
        date: new Date(Date.UTC(2024, 5, 29 + index)).toISOString(),
        finished: index < played,
      })) as unknown as Match[];

    it('por rondas no tiene dieciseisavos', () => {
      const stages = buildStages('rounds', euroResults, knockouts(15), euro);
      expect(stages.map((s) => s.key)).toEqual(['r1', 'r16', 'qf', 'sf', 'finals', 'total']);
      expect(stages.map((s) => s.label)).not.toContain('Dieciseisavos');

      const { users } = buildEvolution(euroResults, 'Ana', 'rounds', stages, {});
      expect(users.find((u) => u.name === 'Ana')?.pointsEvolution).toEqual([
        10, 40, 80, 80, 280, 280,
      ]);
    });

    it('partido a partido empieza en octavos y acaba en la final', () => {
      const stages = buildStages('matches', euroResults, knockouts(15), euro);
      const labels = stages.map((s) => s.label);
      expect(labels).toEqual([
        'Grupos',
        ...Array(8).fill('Octavos'),
        ...Array(4).fill('Cuartos'),
        ...Array(2).fill('Semis'),
        'Finales',
        'Total',
      ]);
      // Cada ronda enseña su nombre una vez y se cierra en su último partido.
      expect(stages.filter((s) => s.showLabel).map((s) => s.label)).toEqual([
        'Grupos',
        'Octavos',
        'Cuartos',
        'Semis',
        'Finales',
        'Total',
      ]);
      expect(stages.filter((s) => s.isRoundBoundary).map((s) => s.matchTitle)).toEqual([
        'Puntuación tras Fase de Grupos',
        'Local 7 vs Visitante 7',
        'Local 11 vs Visitante 11',
        'Local 13 vs Visitante 13',
        'Local 14 vs Visitante 14',
        'Clasificación Final',
      ]);

      // Al cerrar cada ronda los puntos cuadran con los de la clasificación.
      const { users } = buildEvolution(euroResults, 'Ana', 'matches', stages, {});
      const ana = users.find((u) => u.name === 'Ana')?.pointsEvolution ?? [];
      expect(ana[8]).toBe(40);
      expect(ana[12]).toBe(80);
      expect(ana[14]).toBe(80);
      expect(ana[ana.length - 1]).toBe(280);
    });

    it('sin la final jugada no enseña el total', () => {
      const stages = buildStages('matches', euroResults, knockouts(14), euro);
      expect(stages).toHaveLength(15);
      expect(stages[stages.length - 1].label).toBe('Semis');
    });
  });

  it('en «Solo eliminatorias» empieza en dieciseisavos, por rondas y partido a partido', () => {
    const rows = [
      row(1, 'Ana', {
        r32: 10,
        total: 10,
        log: [{ stage: 'r32', amount: 10, msg: 'Ana1' }] as never,
      }),
    ];
    const games = [
      {
        id: 1,
        home: 'Ana1',
        away: 'B',
        round: 'r32',
        date: '2026-06-28T19:00:00Z',
        finished: true,
      },
    ] as unknown as Match[];
    for (const scale of ['rounds', 'matches'] as const) {
      const stages = buildStages(scale, rows, games, undefined, null, true);
      expect(stages.map((s) => s.key)).not.toContain('r1');
      const { users } = buildEvolution(rows, 'Ana', scale, stages, {});
      expect(users[0].pointsEvolution).toHaveLength(stages.length);
      expect(users[0].pointsEvolution[0]).toBe(10);
    }
  });

  it('el Mundial conserva sus 32 partidos de eliminatoria y el total tras el último', () => {
    const worldCup = (played: number): Match[] =>
      Array.from({ length: 32 }, (_, index) => ({
        id: index + 1,
        home: `Local ${index}`,
        away: `Visitante ${index}`,
        round: 'r32',
        date: new Date(Date.UTC(2026, 5, 28) + index * 3600_000).toISOString(),
        finished: index < played,
      })) as unknown as Match[];
    const labels = (played: number) =>
      buildStages('matches', results, worldCup(played)).map((s) => s.label);

    expect(labels(32)).toEqual([
      'Grupos',
      ...Array(16).fill('1/16'),
      ...Array(8).fill('Octavos'),
      ...Array(4).fill('Cuartos'),
      ...Array(2).fill('Semis'),
      ...Array(2).fill('Finales'),
      'Total',
    ]);
    // Con el tercer puesto jugado y la final pendiente todavía no hay total.
    expect(labels(31).slice(-1)).toEqual(['Finales']);
    expect(buildStages('matches', results, worldCup(32))).toEqual(
      buildStages('matches', results, worldCup(32), { firstRound: 'r32', thirdPlaceMatch: true }),
    );
  });
});

describe('cuadro propio', () => {
  const tie = (id: number, round: string, home: string, away: string, winner: string | null) =>
    ({
      id,
      round,
      home,
      away,
      away_team_id: 1,
      winner,
      finished: Boolean(winner),
      date: null,
    }) as unknown as Match;
  const semis = [tie(2, 'bracket-1', 'A', 'B', 'A'), tie(3, 'bracket-1', 'C', 'D', 'C')];
  const games = [tie(1, 'group', 'A', 'B', 'A'), ...semis, tie(4, 'bracket-2', 'A', 'C', 'A')];
  const won = (team: string, amount: number) => ({
    stage: 'cuadro',
    amount,
    msg: `Ganador acertado: ${team}`,
  });
  const results = [
    row(1, 'Ana', {
      r1: 10,
      r32: 80,
      total: 90,
      log: [
        won('A', 20),
        won('A', 50),
        { stage: 'cuadro', amount: 10, msg: 'Subcampeón acertado: C' },
      ],
    } as never),
    row(2, 'Luis', { r1: 15, r32: 20, total: 35, log: [won('C', 20)] } as never),
  ];

  it('nombra sus rondas y reparte los puntos del cuadro entre ellas', () => {
    const stages = buildStages('rounds', results, games);
    expect(stages.map((stage) => stage.label)).toEqual(['Grupos', 'Semis', 'Final']);
    const { users } = buildEvolution(results, 'Ana', 'rounds', stages, {}, games);
    expect(users.find((user) => user.name === 'Ana')?.pointsEvolution).toEqual([10, 30, 90]);
    expect(users.find((user) => user.name === 'Luis')?.pointsEvolution).toEqual([15, 35, 35]);
  });

  it('partido a partido suma en el cruce acertado', () => {
    const stages = buildStages('matches', results, games);
    expect(stages.map((stage) => stage.key)).toEqual(['r1', 'tie-2', 'tie-3', 'tie-4']);
    const { users } = buildEvolution(results, 'Ana', 'matches', stages, {}, games);
    expect(users.find((user) => user.name === 'Luis')?.pointsEvolution).toEqual([15, 15, 35, 35]);
  });

  it('sin grupos y sin nada jugado empieza en su primera ronda', () => {
    const pending = [tie(2, 'bracket-1', 'A', 'B', null), tie(3, 'bracket-1', 'C', 'D', null)];
    expect(buildStages('rounds', results, pending).map((stage) => stage.label)).toEqual(['Semis']);
  });
});

describe('eliminatorias sorteadas ronda a ronda', () => {
  const round = (
    key: string,
    ties: [string, string, string | null, number[]][],
    bestOf = 0,
  ): KnockoutRound => ({
    round: key,
    drawn: true,
    expectedTies: ties.length,
    bestOf,
    ties: ties.map(([home, away, winner, matchIds]) => ({ home, away, winner, matchIds })),
  });
  const entry = (amount: number, msg: string, stage = 'cuadro') => ({ stage, amount, msg });
  const chart = (
    rows: LeaderboardRow[],
    rounds: KnockoutRound[],
    scale: 'rounds' | 'matches' = 'rounds',
    seasonPhases?: ('STANDINGS' | 'MATCHDAYS' | 'KNOCKOUTS')[],
  ) => {
    const drawn = { rounds, seasonPhases };
    const stages = buildStages(scale, rows, [], undefined, drawn);
    const { users } = buildEvolution(rows, 'Ana', scale, stages, {}, [], drawn);
    return {
      labels: stages.map((stage) => stage.label),
      points: users.map((user) => user.pointsEvolution),
    };
  };
  const champions = [
    round('playoff', [['A', 'B', 'A', [1, 2]]]),
    round('r16', [
      ['A', 'C', 'A', [3, 5]],
      ['D', 'E', 'D', [4, 6]],
    ]),
    round('qf', [['A', 'D', null, [7, 8]]]),
  ];
  const ana = (extra: Record<string, unknown> = {}) =>
    row(1, 'Ana', {
      r32: 60,
      total: 60,
      log: [
        entry(10, 'Playoff: acertado que pasa A'),
        entry(20, 'Octavos: acertado que pasa A'),
        entry(30, 'Octavos: acertado que pasa D'),
      ],
      ...extra,
    } as never);

  it('reparte los puntos entre las rondas decididas, sin dieciseisavos ni grupos', () => {
    expect(chart([ana()], champions)).toEqual({
      labels: ['Playoff', 'Octavos'],
      points: [[10, 60]],
    });
  });

  it('partido a partido suma en cada cruce', () => {
    expect(chart([ana()], champions, 'matches')).toEqual({
      labels: ['Playoff', 'Octavos', 'Octavos'],
      points: [[10, 30, 60]],
    });
  });

  it('el campeón se apunta a la final', () => {
    const rounds = [round('sf', [['A', 'B', 'A', [1, 2]]]), round('final', [['A', 'C', 'A', [3]]])];
    const log = [entry(30, 'Semifinales: acertado que pasa A'), entry(100, 'Campeón acertado: A')];
    expect(chart([ana({ r32: 130, total: 130, log })], rounds)).toEqual({
      labels: ['Semifinales', 'Final'],
      points: [[30, 130]],
    });
  });

  it('los playoffs de la NBA llevan sus nombres y la serie exacta va con su ronda', () => {
    const rounds = [
      round('playin', [['A', 'B', 'A', [1]]], 1),
      round('r16', [['A', 'C', 'A', [2, 3, 4, 5]]], 7),
      round('final', [['A', 'D', 'A', [6, 7, 8, 9]]], 7),
    ];
    const log = [
      entry(5, 'Play-in: acertado que gana A'),
      entry(10, 'Primera ronda: acertado que gana A'),
      entry(4, 'Primera ronda: serie exacta, A gana 4-0'),
      entry(50, 'Campeón acertado: A'),
      entry(20, 'Finales: serie exacta, A gana 4-0'),
    ];
    expect(chart([ana({ r32: 89, total: 89, log })], rounds)).toEqual({
      labels: ['Play-in', '1.ª ronda', 'Finales'],
      points: [[5, 19, 89]],
    });
  });

  it('la temporada completa parte de lo ganado en la fase regular', () => {
    const points = { standings: 8, matchPoints: 12, total: 80 };
    const season = ana({ ...points, log: [...ana().points.log!, entry(12, 'x', 'matchday')] });
    expect(chart([season], champions, 'rounds', ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'])).toEqual({
      labels: ['Fase regular', 'Playoff', 'Octavos'],
      points: [[20, 30, 80]],
    });
  });

  it('sin ronda conocida hay un único punto «Eliminatorias»', () => {
    const single = { labels: ['Eliminatorias'], points: [[60]] };
    expect(chart([ana({ log: [] })], champions)).toEqual(single);
    expect(chart([ana()], [])).toEqual(single);
    expect(chart([ana({ log: [entry(60, 'Otro texto: A')] })], champions)).toEqual(single);
  });

  it('sin nada decidido empieza en su primera ronda sorteada', () => {
    const none = ana({ r32: 0, total: 0, log: [] });
    expect(chart([none], [champions[2]]).labels).toEqual(['Cuartos']);
    expect(chart([none], []).labels).toEqual(['Eliminatorias']);
  });
});

it('el cuadro fijo de un torneo oficial usa sus rondas, no dieciseisavos', () => {
  const game = (id: number, round: string, home: string, away: string) =>
    ({ id, round, home, away, away_team_id: 1, winner: home, finished: true }) as unknown as Match;
  const rows = [
    row(1, 'Ana', {
      r32: 50,
      total: 50,
      log: [
        { stage: 'cuadro', amount: 20, msg: 'Ganador acertado: A' },
        { stage: 'cuadro', amount: 30, msg: 'Ganador acertado: A' },
      ],
    } as never),
  ];
  const games = asCustomBracket(
    [
      game(9, 'playin', 'X', 'Y'),
      game(8, 'group', 'A', 'B'),
      game(1, 'sf', 'A', 'B'),
      game(2, 'sf', 'C', 'D'),
      game(3, 'final', 'A', 'C'),
    ],
    rows,
  );
  const stages = buildStages('rounds', rows, games);
  expect(stages.map((stage) => stage.label)).toEqual(['Semis', 'Final']);
  const { users } = buildEvolution(rows, 'Ana', 'rounds', stages, {}, games);
  expect(users[0].pointsEvolution).toEqual([20, 50]);
});
