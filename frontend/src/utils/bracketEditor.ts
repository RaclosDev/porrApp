/** Operaciones puras del editor del cuadro del Mundial (useBracket). */
import { teamKey } from './teamKey';
import { solveThirdPlaceMatrix, thirdPlaceRules } from './matrix';
import { r32SlotIndex, topologyVersion } from './bracketTopology';
import { teamName, type GroupSelection } from './bracketDraft';
import { firstRoundIndex, firstRoundMatches, firstRoundOf } from './bracketTransitions';
import { BRACKET_ROUNDS, WORLD_CUP_2026_FORMAT, firstRoundLabels } from './firstKnockoutRound';
import { buildBracketData, slotName } from './bracketBuilder';
import {
  defaultBracketState,
  type BracketMatch,
  type BracketState,
  type BracketTeam,
} from '../store/useAppStore';
import type {
  GroupOdds,
  GroupStandings,
  Match,
  PredictionData,
  TeamPair,
  TournamentFormat,
} from '../types/api';

const cloneBracket = (state: BracketState): BracketState => JSON.parse(JSON.stringify(state));

const isRealName = (name: string | undefined) => Boolean(name && !name.includes('º'));

/** El cuadro no tiene nada rellenado (no hay borrador local que conservar). */
export const isEmptyBracket = (state: BracketState): boolean =>
  state === defaultBracketState ||
  (!state.final &&
    !state.champion &&
    !state.thirdPlaceMatch &&
    !state.thirdPlaceWinner &&
    BRACKET_ROUNDS.every((round) =>
      [...(state[round]?.left || []), ...(state[round]?.right || [])].every(
        (m) => !isRealName(m.home?.name) && !isRealName(m.away?.name),
      ),
    ));

/** El cuadro tiene la forma del torneo: empieza en su ronda y con sus cruces. */
export const hasShapeOf = (state: BracketState, format: TournamentFormat): boolean =>
  BRACKET_ROUNDS[firstRoundIndex(state)] === format.firstRound &&
  firstRoundMatches(state).length === format.firstKnockoutRound.length;

/** Nombres de los dos equipos de un cruce; con uno solo, también: llegar a la final ya puntúa. */
const matchPair = (m: BracketMatch | null): TeamPair | undefined => {
  const home = m?.home?.name ?? null;
  const away = m?.away?.name ?? null;
  return home || away ? [home, away] : undefined;
};

/** Cruces de una ronda con los huecos («1º Grupo A»…) como null. */
const teamPairs = (matches: BracketMatch[]): TeamPair[] =>
  matches.map((m): TeamPair => [
    m.home?.name && !m.home.name.includes('º') ? m.home.name : null,
    m.away?.name && !m.away.name.includes('º') ? m.away.name : null,
  ]);

const r32Slots = firstRoundMatches;

/** Algún hueco de dieciseisavos sigue sin equipo real. */
export function hasPlaceholderSlots(state: BracketState): boolean {
  const matches = firstRoundMatches(state);
  if (matches.length === 0) return true;
  return matches.some(
    (m) =>
      !m.home?.name ||
      m.home.name.includes('º') ||
      m.home.name.startsWith('3º') ||
      !m.away?.name ||
      m.away.name.includes('º') ||
      m.away.name.startsWith('3º'),
  );
}

/** Algún hueco de la primera ronda tiene ya un equipo real. */
export function hasAnyRealTeam(state: BracketState): boolean {
  const real = (name: string | undefined) =>
    Boolean(name && !name.includes('º') && name !== 'Por definir' && name !== '???');
  return firstRoundMatches(state).some((m) => real(m.home?.name) || real(m.away?.name));
}

/** Terceros que ya tienen cruce en el cuadro oficial (el de Resultados), por el texto de su hueco. */
export function knownThirds(
  officialPoints: GroupStandings,
  groupOdds: GroupOdds,
  games: Match[],
  format: TournamentFormat,
): Record<string, string> {
  const official = buildBracketData(officialPoints, groupOdds, games, format)[
    format.firstRound as 'r32'
  ];
  const teams = new Set(Object.values(groupOdds ?? {}).flatMap((g) => g.map((t) => t.name)));
  const thirds: Record<string, string> = {};
  firstRoundLabels(format.firstKnockoutRound).forEach((pair, index) =>
    pair.forEach((label, side) => {
      const name = slotName(official?.[index]?.[side]);
      if (label.startsWith('3º ') && name && teams.has(name)) thirds[label] = name;
    }),
  );
  return thirds;
}

/**
 * En «solo eliminatorias», pone en los huecos los equipos que ya son primeros o segundos
 * matemáticamente y los terceros con cruce (`knownThirds`), salvo que ya estén en otro hueco.
 * Con `refresh`, los que puso la app se cambian si se corrige quién pasa, salvo los ya elegidos para
 * pasar de ronda. Devuelve el cuadro nuevo, o null si no cambia nada.
 */
export function fillKnownQualifiers(
  state: BracketState,
  officialPoints: GroupStandings,
  groupOdds: GroupOdds | null | undefined,
  thirds: Record<string, string> = {},
  refresh = false,
): BracketState | null {
  if (!officialPoints || Object.keys(officialPoints).length === 0) return null;

  const firstPlace: Record<string, string> = {};
  const secondPlace: Record<string, string> = {};
  Object.entries(officialPoints).forEach(([g, teams]) => {
    Object.entries(teams).forEach(([name, s]) => {
      if (s.status === 1) firstPlace[g] = name;
      if (s.status === 2) secondPlace[g] = name;
    });
  });
  // La clasificación usa la clave saneada; el cuadro, el nombre real.
  for (const places of [firstPlace, secondPlace]) {
    Object.keys(places).forEach((g) => {
      const original = (groupOdds?.[g] || []).find((t) => teamKey(t.name) === places[g]);
      if (original) places[g] = original.name;
    });
  }
  const next = cloneBracket(state);
  const knownIn = (label: string): string | undefined => {
    const group = label.replace(/^[12]º Grupo /, '');
    if (label.startsWith('1º Grupo ')) return firstPlace[group];
    return label.startsWith('2º Grupo ') ? secondPlace[group] : thirds[label];
  };
  const slots = r32Slots(next).flatMap((m) => [m.home, m.away]);
  const before = slots.map((slot) => slot?.name);
  if (refresh) {
    const second = state[BRACKET_ROUNDS[firstRoundIndex(state) + 1]];
    const advanced = [...(second?.left ?? []), ...(second?.right ?? [])].flatMap((m) => [
      m.home?.name,
      m.away?.name,
    ]);
    const wanted = slots.map((slot) =>
      slot?.auto && !advanced.includes(slot.name) ? (knownIn(slot.auto) ?? slot.name) : slot?.name,
    );
    // Varios pueden cambiarse el hueco entre sí; si el que toca se queda en otro, sigue el de antes.
    const clash = () =>
      wanted.findIndex(
        (name, index) =>
          name !== before[index] &&
          wanted.some((other, otherIndex) => otherIndex !== index && other === name),
      );
    for (let index = clash(); index >= 0; index = clash()) wanted[index] = before[index];
    slots.forEach((slot, index) => {
      if (slot) slot.name = wanted[index] ?? slot.name;
    });
  }
  const placed = new Set(firstRoundTeams(next));
  for (const slot of slots) {
    const known = slot?.name && knownIn(slot.name);
    if (!slot || !known || placed.has(known)) continue;
    slot.auto = slot.name;
    slot.name = known;
    placed.add(known);
  }
  return slots.some((slot, index) => slot?.name !== before[index]) ? next : null;
}

/** Coloca en la primera ronda a los clasificados de cada grupo y a los mejores terceros. */
export function applyGroupStage(
  state: BracketState,
  selections: Record<string, GroupSelection>,
  advancingThirds: string[],
  format: TournamentFormat = WORLD_CUP_2026_FORMAT,
): BracketState {
  const next = cloneBracket(state);
  const applySlot = (slot: BracketTeam | null) => {
    if (!slot?.name?.includes('º Grupo')) return;
    const [pos, , group] = slot.name.split(' ');
    const sel = selections[group];
    if (sel) slot.name = pos === '1º' ? sel.first : sel.second;
  };
  r32Slots(next).forEach((m) => {
    applySlot(m.home);
    applySlot(m.away);
  });

  const teamToGroup: Record<string, string> = {};
  Object.keys(selections).forEach((g) => {
    if (selections[g].third) teamToGroup[selections[g].third] = g;
  });

  const rules = thirdPlaceRules(format.firstKnockoutRound);
  const size = format.firstKnockoutRound.length;
  const half = size / 2;
  const solvedMatrix = solveThirdPlaceMatrix(
    advancingThirds.map((t) => ({ team: t, group: teamToGroup[t] })),
    rules,
  );
  if (solvedMatrix) {
    rules.forEach((rule, idx) => {
      const index = r32SlotIndex(
        (rule.side === 'right' ? half : 0) + rule.matchIndex,
        next.topologyVersion,
        size,
      );
      const match = firstRoundOf(next)[index < half ? 'left' : 'right'][index % half];
      const slot = rule.isHome ? match.home : match.away;
      if (slot?.name?.startsWith('3º ')) slot.name = solvedMatrix[idx].team;
    });
  } else {
    const sortedThirds = [...advancingThirds].sort((a, b) =>
      teamToGroup[a].localeCompare(teamToGroup[b]),
    );
    let ti = 0;
    const applyThirdFallback = (slot: BracketTeam | null) => {
      if (slot?.name?.startsWith('3º ') && ti < sortedThirds.length) slot.name = sortedThirds[ti++];
    };
    r32Slots(next).forEach((m) => {
      applyThirdFallback(m.home);
      applyThirdFallback(m.away);
    });
  }
  return next;
}

/** Algún cruce de la primera ronda sigue con un hueco sin rellenar («1º Grupo A»…). */
export const hasIncompleteR32 = (state: BracketState) =>
  r32Slots(state).some(
    (m) => !m.home?.name || m.home.name.includes('º') || !m.away?.name || m.away.name.includes('º'),
  );

/** Equipos ya puestos en la primera ronda. */
export const firstRoundTeams = (state: BracketState): string[] =>
  r32Slots(state)
    .flatMap((m) => [m.home?.name, m.away?.name])
    .filter((name): name is string => isRealName(name));

/** Equipo puesto en dos huecos de la primera ronda, si lo hay. */
export const repeatedInFirstRound = (state: BracketState): string | undefined =>
  firstRoundTeams(state).find((name, index, names) => names.indexOf(name) !== index);

interface PredictionInput {
  state: BracketState;
  userName: string;
  predictionName: string;
  topScorer: string;
  groups: Record<string, GroupSelection>;
  thirds: string[];
  knockoutsOnly: boolean;
  /** El torneo juega el partido por el tercer puesto (sin dato, sí: el Mundial). */
  thirdPlaceMatch?: boolean;
}

/** El pronóstico tal como lo guarda el servidor. */
export function buildBracketPrediction({
  state,
  userName,
  predictionName,
  topScorer,
  groups,
  thirds,
  knockoutsOnly,
  thirdPlaceMatch = true,
}: PredictionInput): PredictionData {
  const pairs = (round: 'r32' | 'r16' | 'qf' | 'sf') => [
    ...teamPairs(state[round].left),
    ...teamPairs(state[round].right),
  ];
  // Una ronda que el torneo no juega no se envía.
  const played = (round: 'r32' | 'r16' | 'qf' | 'sf') => {
    const teams = pairs(round);
    return teams.length ? teams : undefined;
  };
  const r32 = played('r32');
  const formattedGroups: Record<string, string[]> = {};
  Object.keys(groups).forEach((g) => {
    formattedGroups[g] = [groups[g].first, groups[g].second];
    if (groups[g].third) formattedGroups[g].push(groups[g].third);
  });
  return {
    topologyVersion: topologyVersion(state.topologyVersion),
    user: userName,
    prediction: predictionName.trim() || userName || 'Mi predicción',
    r1: r32,
    r32,
    r16: played('r16'),
    qf: played('qf'),
    sf: pairs('sf'),
    final: matchPair(state.final),
    champion: teamName(state.champion),
    thirdPlaceMatch: thirdPlaceMatch ? matchPair(state.thirdPlaceMatch) : undefined,
    thirdPlaceWinner: thirdPlaceMatch ? teamName(state.thirdPlaceWinner) : null,
    scorer: topScorer,
    groups: knockoutsOnly ? {} : formattedGroups,
    thirds: knockoutsOnly ? [] : thirds,
  };
}

/** Estado matemático del equipo en su grupo (0: aún no se sabe). */
export function officialGroupStatus(
  team: string | null | undefined,
  officialPoints: GroupStandings | null | undefined,
  groupOdds: GroupOdds | null | undefined,
): number {
  if (!team || !officialPoints || !groupOdds) return 0;
  for (const groupName of Object.keys(officialPoints)) {
    if (!groupOdds[groupName]?.some((t) => t.name === team)) continue;
    const officialData = officialPoints[groupName][teamKey(team)];
    if (typeof officialData === 'object' && officialData !== null) return officialData.status || 0;
  }
  return 0;
}
