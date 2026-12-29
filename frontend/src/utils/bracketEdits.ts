/**
 * Qué se enseña en «Mi porra» de un torneo con cuadro: lo guardado en el servidor o lo que hay en este
 * dispositivo. Siempre entero (cuadro, grupos y terceros), nunca mitad y mitad.
 */
import { serverNow } from '../services/serverClock';
import type { BracketState } from '../store/useAppStore';
import type { GroupSelection } from './bracketDraft';
import { chosenNow, type Choice } from './chosenAt';
import { readJsonDraft, writeDraft } from './drafts';
import { BRACKET_ROUNDS } from './firstKnockoutRound';

export interface BracketWork {
  bracket: BracketState;
  groups: Record<string, GroupSelection>;
  thirds: string[];
}

/** El usuario acaba de tocar aquí el cuadro, los grupos o los terceros. */
export const markBracketEdited = (groupId: string, userId: string) =>
  writeDraft('bracketedited', groupId, userId, chosenNow());

/** Aquí no hay nada del usuario que no esté guardado. */
export const markBracketSaved = (groupId: string, userId: string) =>
  writeDraft('bracketedited', groupId, userId, null);

const realName = (team: { name?: string } | null | undefined) =>
  team?.name && !team.name.includes('º') ? team.name : null;

/** Equipos puestos en el cuadro, casilla a casilla; `null` si no hay ninguno. */
function bracketPicks(state: BracketState): string | null {
  const matches = BRACKET_ROUNDS.flatMap((round) => [
    ...(state[round]?.left ?? []),
    ...(state[round]?.right ?? []),
  ]);
  const picks = [
    ...[...matches, state.final, state.thirdPlaceMatch].flatMap((m) => [m?.home, m?.away]),
    state.champion,
    state.thirdPlaceWinner,
  ].map(realName);
  return picks.some(Boolean) ? JSON.stringify(picks) : null;
}

const groupPicks = ({ groups, thirds }: BracketWork): string | null => {
  const chosen = Object.entries(groups)
    .filter(([, { first, second, third }]) => first || second || third)
    .map(([group, { first, second, third }]) => [group, first, second, third])
    .sort(([a], [b]) => a.localeCompare(b));
  return chosen.length ? JSON.stringify([chosen, [...thirds].sort()]) : null;
};

/** Si aquí hay algo que no está en lo guardado. Un cuadro vacío no aporta nada. */
function addsTo(local: BracketWork, saved: BracketWork, playsGroups: boolean): boolean {
  const bracket = bracketPicks(local.bracket);
  if (bracket && bracket !== bracketPicks(saved.bracket)) return true;
  const groups = playsGroups ? groupPicks(local) : null;
  return groups !== null && groups !== groupPicks(saved);
}

/** La hora del servidor se calcula con segundos enteros y va algo por detrás: lo muy justo es de aquí. */
const CLOCK_SLACK_MS = 5000;

/**
 * Manda lo guardado, salvo que aquí haya algo distinto tocado después de ese guardado. `ask`: hay algo
 * distinto y no se sabe qué es posterior.
 */
export function bracketToShow(
  local: BracketWork,
  saved: BracketWork,
  { savedAt, playsGroups, groupId, userId }: BracketScope,
): 'saved' | 'local' | 'ask' {
  const edited = readJsonDraft('bracketedited', groupId, userId) as Choice | null | undefined;
  if (edited === null || !addsTo(local, saved, playsGroups)) return 'saved';
  const now = serverNow();
  const at = edited?.at ?? (edited?.device && now ? edited.device + now - Date.now() : undefined);
  if (!at || savedAt == null || (now && at > now + CLOCK_SLACK_MS)) return 'ask';
  return at + CLOCK_SLACK_MS > savedAt ? 'local' : 'saved';
}

interface BracketScope {
  /** Cuándo se guardó lo del servidor, en milisegundos. */
  savedAt: number | null | undefined;
  /** La porra incluye la fase de grupos. */
  playsGroups: boolean;
  groupId: string;
  userId: string;
}
