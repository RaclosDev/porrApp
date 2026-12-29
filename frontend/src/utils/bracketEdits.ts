/**
 * Qué se enseña en «Mi porra» de un torneo con cuadro: lo guardado en el servidor o lo que hay en este
 * dispositivo. Siempre entero (cuadro, grupos y terceros), nunca mitad y mitad.
 */
import { serverNow } from '../services/serverClock';
import type { BracketState } from '../store/useAppStore';
import type { GroupSelection } from './bracketDraft';
import { chosenNow, type Choice } from './chosenAt';
import { readDraft, readJsonDraft, writeDraft } from './drafts';
import { BRACKET_ROUNDS } from './firstKnockoutRound';

export interface BracketWork {
  bracket: BracketState;
  groups: Record<string, GroupSelection>;
  thirds: string[];
  scorer: string;
  name: string;
}

/** Pichichi y nombre de la porra tal como están aquí. */
export type BracketExtra = Pick<BracketWork, 'scorer' | 'name'>;

export const readBracketExtra = (groupId: string, userId: string) =>
  readJsonDraft('bracketextra', groupId, userId) as BracketExtra | null | undefined;

/**
 * Lo que se sabe de la copia de aquí. Con hora (`Choice`), tiene cambios sin guardar; `device: 0`, los
 * tiene y no se sabe de cuándo. `saves`: guardados del servidor en los que se apoya, por su fecha, con los
 * intentos propios que se quedaron sin respuesta. `sending`: lo que se envió, sin
 * tocar después. `null`: sin cambios (copias anteriores).
 */
type BracketMark = Choice & { saves?: number[]; sending?: boolean };

const readMark = (groupId: string, userId: string) =>
  readJsonDraft('bracketedited', groupId, userId) as BracketMark | null | undefined;

const isEdited = (mark: BracketMark | null | undefined) =>
  mark?.at !== undefined || mark?.device !== undefined;

/** Guardados en los que se apoya la copia de aquí. */
export const savesBehind = (groupId: string, userId: string) =>
  readMark(groupId, userId)?.saves ?? [];

/** Hay algo del usuario sin guardar, tocado ahora o en otra visita. */
export const hasBracketEdits = (groupId: string, userId: string) =>
  isEdited(readMark(groupId, userId));

/** El usuario acaba de tocar aquí el cuadro, los grupos o los terceros. */
export const markBracketEdited = (groupId: string, userId: string, saves: number[] = []) =>
  writeDraft('bracketedited', groupId, userId, { ...chosenNow(), saves });

/** Aquí no hay nada del usuario que no esté guardado. */
export const markBracketSaved = (groupId: string, userId: string, saves: number[] = []) =>
  writeDraft('bracketedited', groupId, userId, { saves });

/** Ha elegido seguir con lo de aquí sabiendo que existe ese guardado: no se vuelve a preguntar por él. */
export function keepBracketOver(groupId: string, userId: string, saves: number[]) {
  const mark = readMark(groupId, userId);
  const edited = isEdited(mark) ? mark : { device: 0 };
  writeDraft('bracketedited', groupId, userId, { ...edited, saves });
}

/** Mientras no se conteste a la pregunta, lo de aquí sigue sin guardar y se vuelve a preguntar. */
export const leaveBracketUnanswered = (groupId: string, userId: string) =>
  writeDraft('bracketedited', groupId, userId, { device: 0, saves: savesBehind(groupId, userId) });

/** Fecha del próximo guardado: posterior a los conocidos, para reconocerlo si se pierde la respuesta. */
export function nextSaveAt(saves: number[]): number | undefined {
  const now = serverNow();
  return now === null ? undefined : Math.max(now, ...saves.map((at) => at + 1));
}

/** Apunta un envío que sale, para saber si entre tanto se toca algo y dejarlo bien al guardarse. */
export function bracketSending(groupId: string, userId: string, saves: number[]) {
  writeDraft('bracketedited', groupId, userId, {
    ...readMark(groupId, userId),
    saves,
    sending: true,
  });
  const sent = readDraft('bracketedited', groupId, userId);
  const isTouched = () => readDraft('bracketedited', groupId, userId) !== sent;
  /** `dirty`: ya se había tocado algo en un intento anterior del mismo envío. */
  const onSaved = (savedAt: number | undefined, dirty: boolean) => {
    const touched = dirty || isTouched();
    // Con respuesta, los intentos de aquí ya no cuentan: con el reloj adelantado taparían lo de otro móvil.
    const later = savesBehind(groupId, userId).filter(
      (at) => savedAt === undefined || (at > savedAt && !saves.includes(at)),
    );
    const known = savedAt === undefined ? later : [savedAt, ...later];
    if (touched) keepBracketOver(groupId, userId, known);
    else markBracketSaved(groupId, userId, known);
    return { touched, saves: known };
  };
  return { isTouched, onSaved };
}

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
  if (local.scorer && local.scorer !== saved.scorer) return true;
  if (local.name && local.name !== saved.name) return true;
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
  { savedAt, playsGroups, groupId, userId, conflict }: BracketScope,
): 'saved' | 'local' | 'ask' {
  const adds = addsTo(local, saved, playsGroups);
  if (conflict) return adds ? 'ask' : 'saved';
  const edited = readMark(groupId, userId);
  const saves = edited?.saves ?? [];
  // La respuesta es de antes del último guardado hecho aquí: aún no lo trae.
  const outdated = saves.some((at) => at > (savedAt ?? 0));
  if (edited !== undefined && !isEdited(edited)) return outdated ? 'local' : 'saved';
  if (!adds) return 'saved';
  if (saves.includes(savedAt ?? 0)) return 'local';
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
  /** El servidor no ha aceptado lo de aquí: se editó sobre otro guardado. */
  conflict?: boolean;
}
