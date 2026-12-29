import type { PredictionData } from '../types/api';

type Rounds = (string | null)[][];
type Games = (number | null)[][];
type Zones = [table: string, zones: [zone: string, teams: number[]][]][];
type Known = Pick<
  PredictionData,
  'knownRounds' | 'knownSeriesGames' | 'knownGroups' | 'knownStandings'
>;

/** Lo que aquí se cree guardado. Si no se sabe cuál de varios es, uno distinto de lo que se envía: está tocado. */
const pickKnown = <T>(all: T[], mine: T): T =>
  all.find((one) => JSON.stringify(one) !== JSON.stringify(mine)) ?? all[0];

/** Las rondas y, si las hay, las series, cruce a cruce. */
function knownTies(all: [Rounds, Games][], mine: [Rounds, Games]): [Rounds, Games] {
  const longest = (rows: unknown[][]) => Math.max(0, ...rows.map((row) => row?.length ?? 0));
  const every = [mine, ...all].map(([rounds]) => rounds);
  const rounds: Rounds = [];
  const games: Games = [];
  for (let i = 0; i < longest(every); i++) {
    rounds.push([]);
    games.push([]);
    for (let j = 0; j < longest(every.map((one) => one[i])); j++) {
      const at = ([one, series]: [Rounds, Games]): [string | null, number | null] => [
        one[i]?.[j] ?? null,
        series[i]?.[j] ?? null,
      ];
      const [pick, length] = pickKnown(all.map(at), at(mine));
      rounds[i].push(pick);
      games[i].push(length);
    }
  }
  return [rounds, games];
}

function knownGroups(all: Record<string, string[]>[], mine: Record<string, string[]>) {
  const names = new Set([mine, ...all].flatMap(Object.keys));
  return Object.fromEntries(
    [...names].flatMap((name) => {
      const known = pickKnown(
        all.map((one) => one[name]),
        mine[name],
      );
      return known ? [[name, known]] : [];
    }),
  );
}

function knownZones(all: Zones[], mine: Zones): Record<string, Record<string, number[]>> {
  const flat = (one: Zones) =>
    new Map(
      one.flatMap(([table, zones]) =>
        zones.flatMap(([zone, teams]) =>
          teams.map((team) => [JSON.stringify([table, team]), zone] as const),
        ),
      ),
    );
  const others = all.map(flat);
  const own = flat(mine);
  const result: Record<string, Record<string, number[]>> = {};
  for (const key of new Set([own, ...others].flatMap((one) => [...one.keys()]))) {
    const zone = pickKnown(
      others.map((one) => one.get(key) ?? null),
      own.get(key) ?? null,
    );
    if (!zone) continue;
    const [table, team] = JSON.parse(key) as [string, number];
    ((result[table] ??= {})[zone] ??= []).push(team);
  }
  return result;
}

/**
 * Lo que este dispositivo cree guardado, para que el servidor respete lo que no ha tocado y otro cambió mientras.
 * `bases`: lo que había al empezar y los envíos sin confirmar; `mine`, lo que se envía (todo de `baseOf`).
 */
export function knownPicks(
  kind: 'custom' | 'knockout' | 'zones',
  bases: string[],
  mine: string,
): Known {
  const all = bases.map((one) => JSON.parse(one) as unknown);
  const own = JSON.parse(mine) as unknown;
  if (kind === 'zones') return { knownStandings: knownZones(all as Zones[], own as Zones) };
  if (kind === 'knockout') {
    const ties = all as [Rounds, Games][];
    const [rounds, games] = ties.length > 1 ? knownTies(ties, own as [Rounds, Games]) : ties[0];
    return { knownRounds: rounds, knownSeriesGames: games };
  }
  const brackets = all as [[string, string[]][], Rounds][];
  const [groups, rounds] = own as [[string, string[]][], Rounds];
  return {
    knownGroups: knownGroups(
      brackets.map(([one]) => Object.fromEntries(one)),
      Object.fromEntries(groups),
    ),
    knownRounds: knownTies(
      brackets.map(([, one]) => [one, []]),
      [rounds, []],
    )[0],
  };
}
