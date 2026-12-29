/**
 * Borradores locales (sin guardar en el servidor) por usuario y liga.
 *
 * Las claves antiguas (`draft_<tipo>_<liga>`) no llevaban usuario, así que en un dispositivo
 * compartido una persona veía el borrador de otra. Un borrador antiguo se migra al primer
 * usuario que lo lee y desaparece de la clave sin usuario.
 */
import { hasValidGroupSelections, normalizeGroupsDraft, type GroupSelection } from './bracketDraft';
import { safeLocal } from '../services/safeStorage';

/** Borradores que se envían solos (`services/pendingDrafts`); el resto espera a que se pulse guardar. */
export type UnsentDraftKind = 'matchday' | 'custom' | 'knockout' | 'zones' | 'race';
type DraftKind =
  | UnsentDraftKind
  | 'board'
  | 'boardmatch'
  | 'boardtournament'
  | 'bracket'
  /** Última vez que se tocó aquí el cuadro o sus grupos (`utils/bracketEdits`). */
  | 'bracketedited'
  /** Pichichi y nombre de la porra, que van con el cuadro. */
  | 'bracketextra'
  | 'groups'
  | 'advancing';

const DRAFT_PREFIX = 'draft_';
const ANONYMOUS = 'anon';
/** Borrador de «Crear liga» (`createLeague/draft/storage`); no lleva usuario en la clave. */
export const CREATE_LEAGUE_DRAFT_KEY = 'createLeagueDraft';

export const draftKey = (kind: DraftKind, groupId: string, userId: string): string =>
  `${DRAFT_PREFIX}${kind}_u${userId || ANONYMOUS}_g${groupId}`;

const legacyDraftKey = (kind: DraftKind, groupId: string): string =>
  `${DRAFT_PREFIX}${kind}_${groupId}`;

/** Texto guardado del borrador, o `null` si no hay. */
export function readDraft(kind: DraftKind, groupId: string, userId: string): string | null {
  if (!groupId) return null;
  const key = draftKey(kind, groupId, userId);
  const current = safeLocal.getItem(key);
  if (current !== null) return current;
  const legacyKey = legacyDraftKey(kind, groupId);
  const legacy = safeLocal.getItem(legacyKey);
  if (legacy === null) return null;
  safeLocal.removeItem(legacyKey);
  safeLocal.setItem(key, legacy);
  return legacy;
}

/** Borrador ya interpretado como JSON; `undefined` si no hay o está corrupto. */
export function readJsonDraft(kind: DraftKind, groupId: string, userId: string): unknown {
  const raw = readDraft(kind, groupId, userId);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function writeDraft(kind: DraftKind, groupId: string, userId: string, value: unknown): void {
  if (!groupId) return;
  safeLocal.setItem(draftKey(kind, groupId, userId), JSON.stringify(value));
}

export function removeDraft(kind: DraftKind, groupId: string, userId: string): void {
  safeLocal.removeItem(draftKey(kind, groupId, userId));
  safeLocal.removeItem(legacyDraftKey(kind, groupId));
}

const draftKeys = () => safeLocal.keys().filter((key) => key.startsWith(DRAFT_PREFIX));

/** Si `userId` tiene en el dispositivo algún borrador de los que se envían solos. */
export const hasUnsentDrafts = (userId: string): boolean =>
  draftKeys().some((key) => key.includes(`_u${userId}_g`) && !/board|bracket|groups|adv/.test(key));

/** Borra los borradores de `userId` en una liga (al salir de ella o si se borra); los de otra cuenta no se tocan. */
export function clearGroupDrafts(groupId: string, userId: string): void {
  if (!groupId) return;
  draftKeys()
    .filter((key) => key.endsWith(`_u${userId || ANONYMOUS}_g${groupId}`))
    .forEach((key) => safeLocal.removeItem(key));
  (['matchday', 'bracket', 'groups', 'advancing'] as const).forEach((kind) =>
    safeLocal.removeItem(legacyDraftKey(kind, groupId)),
  );
}

/** Borra todos los borradores de todos los usuarios, también el de crear liga (al cerrar sesión). */
export function clearAllDrafts(): void {
  [...draftKeys(), CREATE_LEAGUE_DRAFT_KEY].forEach((key) => safeLocal.removeItem(key));
}

/**
 * Al caducar la sesión sola se quedan los borradores de `userId`: van con su nombre y los recupera al
 * volver a entrar. Los de otros y los que no llevan usuario se borran igual.
 */
export function clearDraftsExceptOf(userId: string): void {
  const mine = `_u${userId}_g`;
  [...draftKeys(), CREATE_LEAGUE_DRAFT_KEY]
    .filter((key) => !userId || !key.includes(mine))
    .forEach((key) => safeLocal.removeItem(key));
}

/** Si en este dispositivo hay algún borrador que se perdería al limpiar los datos locales. */
export const hasDrafts = (): boolean =>
  draftKeys().length > 0 || safeLocal.getItem(CREATE_LEAGUE_DRAFT_KEY) !== null;

/** Fase de grupos guardada en local por este usuario para esta liga. */
export const readGroupsDraft = (
  groupId: string,
  userId: string,
): Record<string, GroupSelection> => {
  const raw = readJsonDraft('groups', groupId, userId);
  if (!raw || typeof raw !== 'object') return {};
  const parsed = normalizeGroupsDraft(raw);
  return hasValidGroupSelections(parsed) ? parsed : {};
};

/** undefined: no hay borrador válido; []: el usuario desmarcó todos sus terceros. */
export const readThirdsDraft = (groupId: string, userId: string): string[] | undefined => {
  const raw = readJsonDraft('advancing', groupId, userId);
  return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === 'string') : undefined;
};
