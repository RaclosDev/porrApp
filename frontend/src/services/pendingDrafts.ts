/**
 * Envía lo que se predijo sin red. Cada pantalla deja su borrador en el dispositivo (`utils/drafts`) y,
 * si no llega a guardarse, sale de aquí: al abrir la app, al volver la conexión y al salir de la pantalla,
 * sea de la liga que sea. Se carga aparte: el arranque no lo necesita.
 */
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useAppStore } from '../store/useAppStore';
import type {
  GrandPrixPicks,
  MatchdayPredictionInput,
  PredictionData,
  PredictionSaved,
  PredictionSummary,
} from '../types/api';
import { samePick } from '../components/grandPrix/grandPrix';
import {
  chosenBefore,
  chosenLater,
  chosenNow,
  lateChoice,
  undoneElsewhere,
  type Choice,
} from '../utils/chosenAt';
import { keepClosed } from '../utils/customBracketPrediction';
import { knockoutPrediction, mergeKnockoutDraft, type KnockoutDraft } from '../utils/knockoutDraw';
import {
  draftKey,
  readDraft,
  readJsonDraft,
  removeDraft,
  hasUnsentDrafts,
  writeDraft,
  type UnsentDraftKind,
} from '../utils/drafts';
import { errorMessage } from '../utils/errors';
import { hasPrediction, parseDraft, unsentCount, type Draft } from '../utils/matchday';
import {
  buildSubmission,
  discardedText,
  MAX_PER_REQUEST,
  OVERRIDDEN_TEXT,
  sendableDraft,
  SURVIVOR_UNDO,
  withoutSaved,
  withSent,
} from '../utils/unsentMatchday';
import {
  createPrediction,
  fetchCustomLockState,
  fetchGrandPrixBoard,
  fetchGroup,
  fetchMatchdayFixtures,
  fetchMe,
  fetchSurvivorStatus,
  saveGrandPrixPick,
  submitMatchdayPredictions,
} from './api';
import { knownPicks } from '../utils/knownPicks';
import { ApiError, isApiError } from './apiError';
import { myGroupsQuery, myPredictionsQuery } from './queries';
import { queryClient } from './queryClient';
import { queryKeys } from './queryKeys';
import { safeLocal } from './safeStorage';
import { SESSION_REVISION_KEY } from './sessionHint';

/** Los cuadros que se guardan solos y enteros: el propio, el sorteado ronda a ronda y las zonas. */
export type BracketDraftKind = Exclude<UnsentDraftKind, 'matchday' | 'race'>;

/**
 * Borrador de un cuadro. `base` es lo que había en el servidor al empezar a cambiarlo; la hora, la del último
 * cambio.
 */
export interface BracketDraft extends Choice {
  base: string;
  /** Fecha de lo guardado en `base`; cero si no había nada. */
  baseAt?: number;
  /** Lo que se intentó enviar sin confirmar: si se perdió la respuesta, puede estar ya en el servidor. */
  sent?: string[];
  /** Lo que quedó en el servidor al guardar, si allí se le sumó lo de otro dispositivo. */
  stored?: string;
  /** Lo que se envía; null si aún falta algo por elegir. */
  data?: PredictionData | null;
}

/** Predicción de un Gran Premio que ya se pidió guardar. */
interface RaceDraft extends Choice {
  base: GrandPrixPicks | null;
  sent?: GrandPrixPicks[];
  pick: GrandPrixPicks;
}
export type RaceDrafts = Record<string, RaceDraft>;

/** Cuándo se eligió lo guardado. Sin fecha, es de antes de apuntarse: anterior a cualquier borrador con hora. */
export const savedAt = (saved: PredictionSummary | null | undefined): number | undefined =>
  saved && saved.chosenAt !== undefined ? (saved.chosenAt ?? 0) : undefined;

/**
 * Si el borrador vale sobre lo que hay en el servidor: es de aquí (lo de antes de empezar a cambiar o algo que se
 * envió) o se eligió antes que el borrador. Lo de antes no vale si se volvió a ello en otro dispositivo.
 */
export const isOwnBase = (draft: BracketDraft, server: string, at?: number): boolean =>
  !(undoneElsewhere(draft, server, at) && chosenBefore(draft, at)) &&
  (server === draft.base ||
    server === draft.stored ||
    Boolean(draft.sent?.includes(server)) ||
    chosenLater(draft, at));

/**
 * Lo elegido aquí y lo que se guardó después en otro dispositivo caben en el mismo cuadro propio: cruces y grupos
 * distintos y todos los equipos llegan a donde se les hace pasar. El servidor los suma al enviarlo.
 */
export function fitsSaved(kind: BracketDraftKind, draft: BracketDraft, server: string): boolean {
  // Con lo mismo que al empezar no hay nada que sumar: lo decide `isOwnBase`.
  if (kind !== 'custom' || !draft.data || server === draft.base) return false;
  const own = baseOf(kind, draft.data);
  // Con otro envío sin confirmar no se sabe de dónde se partía.
  if (draft.sent?.some((one) => one !== own)) return false;
  type Bracket = [[string, string[]][], (string | null)[][]];
  const [base, mine, saved] = [draft.base, own, server].map((one) => JSON.parse(one) as Bracket);
  const clash = (before: unknown, here: unknown, there: unknown) => {
    const [a, b, c] = [before, here, there].map((one) => JSON.stringify(one));
    return a !== b && a !== c && b !== c;
  };
  const [groups, myGroups, savedGroups] = [base, mine, saved].map(([one]) => new Map(one));
  if (
    [...myGroups.keys()].some((name) =>
      clash(groups.get(name), myGroups.get(name), savedGroups.get(name)),
    )
  )
    return false;
  const shape = ([, rounds]: Bracket) => rounds.map((round) => round.length).join();
  if (shape(base) !== shape(mine) || shape(saved) !== shape(mine)) return false;
  const merged = mine[1].map((round, i) =>
    round.map((pick, j) => (pick === base[1][i][j] ? saved[1][i][j] : pick)),
  );
  return merged.every((round, i) =>
    round.every(
      (pick, j) =>
        pick !== null &&
        !clash(base[1][i][j], mine[1][i][j], saved[1][i][j]) &&
        (i === 0 || pick === merged[i - 1][j * 2] || pick === merged[i - 1][j * 2 + 1]),
    ),
  );
}

const sorted = (value: object | null | undefined) =>
  Object.entries(value ?? {}).sort(([a], [b]) => a.localeCompare(b));

/** La parte de una predicción guardada que cambia cada pantalla, para saber si es la misma. */
export function baseOf(
  kind: BracketDraftKind,
  data: Partial<PredictionData> | null | undefined,
): string {
  if (kind === 'knockout')
    return JSON.stringify([data?.customRounds ?? [], data?.customSeriesGames ?? []]);
  if (kind === 'zones')
    return JSON.stringify(
      sorted(data?.standings).map(([table, zones]) => [
        table,
        sorted(zones)
          .filter(([, teams]) => teams?.length)
          .map(([zone, teams]) => [zone, [...teams].sort((a, b) => a - b)]),
      ]),
    );
  return JSON.stringify([Object.entries(data?.groups ?? {}).sort(), data?.customRounds ?? []]);
}

/** La base de un borrador de cuadro propio, como predicción. */
export function customBase({ base }: BracketDraft) {
  const [groups, customRounds] = JSON.parse(base) as [[string, string[]][], string[][]];
  return { groups: Object.fromEntries(groups), customRounds };
}

/** Repone lo que ya ha empezado de un cuadro propio completo. Null si no hay nada que reponer o ya no cuenta nada. */
async function withoutStarted(
  groupId: string,
  draft: BracketDraft,
  data: PredictionData,
  saved: Partial<PredictionData> | null | undefined,
) {
  const lock = await fetchCustomLockState(Number(groupId));
  const stored = saved?.customRounds ?? [];
  const missed = lock.lockedPicks.some((row, round) =>
    row.some((closed, tie) => closed && !stored[round]?.[tie]),
  );
  if (lock.fullyLocked || missed) return null;
  const picks = (data.customRounds ?? []).map((round) => round.map((pick) => pick ?? ''));
  const kept = keepClosed({
    // En cada cruce solo cuentan los dos equipos que se han hecho pasar, el de aquí y el guardado.
    firstRound: (picks[0] ?? []).map((team, tie) => [team, stored[0]?.[tie] ?? team]),
    picks,
    groups: data.groups ?? {},
    saved,
    base: customBase(draft),
    pickLocked: (round, tie) => Boolean(lock.lockedPicks[round]?.[tie]),
    groupLocked: (group) => lock.lockedGroups.includes(group),
  });
  return kept && { ...kept, complete: kept.picks.every((round) => round.every(Boolean)) };
}

// --- Quién envía cada borrador ---

/** Borradores con su pantalla abierta: los envía ella. */
const owned = new Map<string, number>();
/** Borradores con un envío en camino, de la pantalla o de aquí. */
const sending = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Avisa al cambiar un envío o un borrador de carreras. */
export function onDraftsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const draftInFlight = (key: string) => sending.get(key);

/** Apunta un envío en camino, para que nadie más mande lo mismo a la vez. */
export function trackDraft<T>(key: string, request: Promise<T>): Promise<T> {
  sending.set(key, request);
  changed();
  const done = () => {
    if (sending.get(key) === request) sending.delete(key);
    changed();
  };
  request.then(done, done);
  return request;
}

/** La pantalla se hace cargo del borrador mientras está abierta; al cerrarse, lo que quede sale de aquí. */
export function ownDraft(key: string): () => void {
  owned.set(key, (owned.get(key) ?? 0) + 1);
  return () => {
    const left = (owned.get(key) ?? 1) - 1;
    if (left > 0) owned.set(key, left);
    else owned.delete(key);
    if (safeLocal.getItem(key) !== null) void sendPendingDrafts();
  };
}

const merges = new Set<(key: string) => void>();

/** Avisa si al guardar un cuadro el servidor le ha sumado lo que se cambió en otro dispositivo. */
export function onBracketMerged(listener: (key: string) => void): () => void {
  merges.add(listener);
  return () => merges.delete(listener);
}

/** Lo que hay en el servidor, si se acaba de leer. */
function storedBase(kind: BracketDraftKind, groupId: string): string | undefined {
  const { queryKey } = myPredictionsQuery(true);
  if (queryClient.getQueryState(queryKey)?.isInvalidated !== false) return undefined;
  const mine = queryClient.getQueryData(queryKey)?.find((one) => String(one.groupId) === groupId);
  return mine?.data ? baseOf(kind, mine.data) : undefined;
}

/** Fecha de lo que se tiene por guardado en una liga: cero si no hay nada, sin dato si no se sabe. */
export const knownSavedAt = (groupId: string): number | undefined => {
  const mine = queryClient.getQueryData(myPredictionsQuery(true).queryKey);
  if (!mine) return undefined;
  const saved = mine.find((one) => String(one.groupId) === groupId);
  return saved ? savedAt(saved) : 0;
};

/** Lo que el servidor acaba de confirmar pasa a ser lo guardado, aunque no haya red para volver a leerlo. */
function noteSaved(
  kind: BracketDraftKind,
  groupId: string,
  user: string,
  data: PredictionData,
  { id, participantName = '', chosenAt }: Partial<PredictionSaved>,
) {
  // Con otra cuenta ya abierta, lo que hay en la caché es suyo.
  if (useAppStore.getState().userId !== user) return;
  queryClient.setQueryData(myPredictionsQuery(true).queryKey, (mine) => {
    if (!mine) return mine;
    const old = mine.find((one) => String(one.groupId) === groupId);
    if (!old && !id) return mine;
    const saved: PredictionSummary = {
      ...(old ?? {
        key: String(id),
        hash: String(id),
        paid: false,
        participantName,
        userId: null,
        predictionName: data.prediction ?? null,
        groupId: Number(groupId),
      }),
      // En una temporada, los cruces y las zonas se guardan por separado.
      data: {
        ...old?.data,
        ...data,
        ...(kind === 'knockout' && { customSeriesGames: data.customSeriesGames }),
      },
      chosenAt,
    };
    return old ? mine.map((one) => (one === old ? saved : one)) : [...mine, saved];
  });
}

/** Un fallo de red con el dispositivo sin conexión: se reintenta al volver, no hay nada que corregir. */
export function wentOffline(error: unknown): boolean {
  if (!isApiError(error, 0) || navigator.onLine !== false) return false;
  onlineManager.setOnline(false);
  return true;
}

/**
 * Con un envío en camino la pantalla no deja tocar, y una consulta sin red espera a que vuelva: aquí falla en cuanto
 * se va, el envío se da por no hecho y se sigue eligiendo sobre el borrador. Al volver la red se empieza de nuevo.
 */
async function whileOnline<T>(request: Promise<T>): Promise<T> {
  let stop = () => {};
  const cut = new Promise<never>((_, reject) => {
    const fail = () => reject(new ApiError(0, 'Sin conexión'));
    if (!onlineManager.isOnline()) fail();
    else
      stop = onlineManager.subscribe((online) => {
        if (!online) fail();
      });
  });
  try {
    return await Promise.race([request, cut]);
  } finally {
    stop();
  }
}

// --- Envíos ---

/**
 * Guarda un cuadro y retira su borrador. Si mientras tanto se ha cambiado, el borrador se queda y parte ya
 * de lo que se acaba de guardar. Si el servidor dice que está cerrado, se descarta.
 */
export function submitBracket(
  kind: BracketDraftKind,
  groupId: string,
  user: string,
  data: PredictionData,
  /** Solo desde su pantalla: en cuanto el servidor lo confirma, antes de volver a leer nada. */
  onSaved?: () => void,
): Promise<void> {
  const key = draftKey(kind, groupId, user);
  const read = () => readJsonDraft(kind, groupId, user) as BracketDraft | undefined;
  const draft = read();
  if (draft)
    writeDraft(kind, groupId, user, {
      ...draft,
      sent: [...new Set([...(draft.sent ?? []), baseOf(kind, data)])],
    });
  const sentDraft = safeLocal.getItem(key);
  // Con el mismo cuadro a la vista en otro dispositivo, el servidor respeta lo que aquí no se ha tocado. Si un envío
  // distinto se quedó sin confirmar, no se sabe qué hay guardado: volver a lo de antes también es tocarlo.
  const mine = baseOf(kind, data);
  const unsure = draft?.sent?.filter((one) => one !== draft.base && one !== mine) ?? [];
  const body = {
    ...data,
    ...lateChoice(draft),
    ...(draft && knownPicks(kind, [draft.base, ...unsure], mine)),
    // Solo se puede tocar con lo guardado a la vista: lo que falta se ha quitado a propósito.
    ...(kind === 'knockout' && { removalsMeant: true }),
  };
  return trackDraft(
    key,
    createPrediction(body, groupId).then(
      async (result: Partial<PredictionSaved> = {}) => {
        const current = read();
        if (safeLocal.getItem(key) === sentDraft) removeDraft(kind, groupId, user);
        else if (current)
          writeDraft(kind, groupId, user, {
            ...current,
            base: baseOf(kind, data),
            baseAt: result.chosenAt,
            sent: undefined,
          });
        onSaved?.();
        noteSaved(kind, groupId, user, data, result);
        void queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(groupId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.myLeagueSummaries() });
        try {
          await whileOnline(queryClient.invalidateQueries({ queryKey: queryKeys.myPredictions() }));
        } catch {
          // Guardado, pero sin red para releerlo: no queda nada por enviar y la consulta sale al volver.
          return;
        }
        const stored = storedBase(kind, groupId);
        if (stored === undefined || stored === mine) return;
        // El servidor ha mezclado lo de otro dispositivo: la pantalla lo enseña si no se está cambiando nada más.
        const newer = read();
        if (newer) writeDraft(kind, groupId, user, { ...newer, stored });
        else merges.forEach((listener) => listener(key));
      },
      async (error: unknown) => {
        if (kind === 'custom' && isApiError(error, 400)) {
          // El administrador ha cambiado los cruces: con los nuevos a la vista, la pantalla dice qué falta.
          const current = read();
          if (current)
            writeDraft(kind, groupId, user, {
              ...current,
              sent: current.sent?.filter((one) => one !== mine),
            });
          await whileOnline(
            Promise.all(
              [
                queryKeys.customMatches(groupId),
                queryKeys.customTeams(groupId),
                queryKeys.customLockState(groupId),
              ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
            ),
          ).catch(() => undefined);
        }
        if (isApiError(error, 409)) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.customLockState(groupId) });
          if (kind === 'zones')
            void queryClient.invalidateQueries({ queryKey: queryKeys.seasonStandings(groupId) });
          // Enviado desde su pantalla, se quita solo lo cerrado y sale el resto: ella misma o, si ya se ha
          // cerrado, `sendBracket`. Las zonas se cierran enteras: solo las repone su pantalla.
          const current = (onSaved || (kind !== 'zones' && owned.has(key))) && read();
          if (current)
            writeDraft(kind, groupId, user, {
              ...current,
              sent: current.sent?.filter((one) => one !== mine),
            });
          else removeDraft(kind, groupId, user);
        }
        throw error;
      },
    ),
  );
}

/** Avisos de un cuadro propio enviado fuera de su pantalla. Dicen la liga: puede no ser la que se está viendo. */
const NOTICES = {
  kept: (own: string) => `Lo que ya había empezado de ${own} se queda como lo tenías guardado.`,
  lost: (own: string) => `Lo que ya había empezado de ${own} no se guardó.`,
  unfinished: (own: string) => `Falta algo por elegir en ${own}: termínalo en «Mi porra».`,
  changed: (own: string) => `Han cambiado los cruces de ${own}: revísalo en «Mi porra».`,
};

async function notice(kind: keyof typeof NOTICES, { groupId, check }: Sending) {
  const mine = await whileOnline(queryClient.fetchQuery(myGroupsQuery(true))).catch(() => []);
  check();
  const name = mine.find((league) => String(league.id) === groupId)?.name;
  toast(NOTICES[kind](name ? `tu cuadro de «${name}»` : 'tu cuadro'), {
    id: `closed-part-${groupId}`,
  });
}

interface Sending {
  groupId: string;
  user: string;
  /** Corta si ya no es la misma sesión: nunca se envía con otra cuenta. */
  check: () => void;
}

/** Lo que tiene guardado la persona en una liga, recién pedido. */
async function savedPrediction(groupId: string) {
  const mine = await queryClient.fetchQuery({ ...myPredictionsQuery(true), staleTime: 0 });
  return mine.find((prediction) => String(prediction.groupId) === groupId);
}

/** Vuelve a mirar lo guardado y dice si ya no es lo que se tenía: se cambió desde otro dispositivo. */
export async function savedElsewhere(kind: BracketDraftKind, groupId: string): Promise<boolean> {
  const before = queryClient.getQueryData(myPredictionsQuery(true).queryKey);
  if (!before) return false;
  const known = before.find((prediction) => String(prediction.groupId) === groupId);
  const now = await savedPrediction(groupId);
  return baseOf(kind, known?.data) !== baseOf(kind, now?.data);
}

async function sendBracket(kind: BracketDraftKind, target: Sending) {
  const { groupId, user, check } = target;
  const draft = readJsonDraft(kind, groupId, user) as BracketDraft | undefined;
  // A medias no se puede guardar: se queda para cuando se termine. Las eliminatorias se arman aquí mismo.
  if (!draft || (!draft.data && kind !== 'knockout')) return;
  let data = draft.data;
  let kept: Awaited<ReturnType<typeof withoutStarted>> = null;
  const saved = await whileOnline(savedPrediction(groupId));
  check();
  if (kind === 'knockout') {
    const state = await fetchCustomLockState(Number(groupId));
    const rounds = state.knockoutRounds ?? [];
    if (rounds.length === 0) return;
    const merged = mergeKnockoutDraft(
      rounds,
      (round, tie) => state.fullyLocked || Boolean(state.lockedPicks[round]?.[tie]),
      draft as KnockoutDraft,
      saved?.data,
      savedAt(saved),
    );
    const next = merged.changed
      ? knockoutPrediction(
          rounds,
          merged.picks,
          useAppStore.getState().userName,
          saved?.predictionName ?? '',
          merged.games,
          Boolean(saved?.data?.customRounds?.length),
        )
      : null;
    check();
    if (merged.discarded > 0) toast.error(discardedText(merged.discarded));
    if (merged.overridden > 0) toast(OVERRIDDEN_TEXT, { id: 'overridden' });
    if (!next) return removeDraft(kind, groupId, user);
    data = next;
    // Lo ya mezclado y avisado no se repite si este envío falla.
    writeDraft(kind, groupId, user, {
      ...draft,
      base: baseOf(kind, saved?.data),
      baseAt: saved ? savedAt(saved) : 0,
      picks: merged.picks,
      games: merged.games,
      data,
    });
  } else {
    if (kind === 'custom' && data) {
      kept = await withoutStarted(groupId, draft, data, saved?.data);
      check();
      const { groups, picks } = kept ?? {};
      if (kept)
        data = { ...data, groups, customRounds: picks, champion: picks?.at(-1)?.[0] ?? null };
    }
    const now = baseOf(kind, saved?.data);
    // Ya está guardado, o se eligió más tarde desde otro dispositivo: manda lo del servidor.
    const same = now === baseOf(kind, data);
    const ours =
      isOwnBase(draft, now, savedAt(saved)) ||
      (kept?.complete !== false && fitsSaved(kind, { ...draft, data }, now));
    if (same || !ours) {
      if (!same) toast(OVERRIDDEN_TEXT, { id: 'overridden' });
      removeDraft(kind, groupId, user);
      if (same && kept?.touched) await notice(kept.lost ? 'lost' : 'kept', target);
      return;
    }
    if (kept && !kept.complete) {
      // Sin nada que enviar no se vuelve a mirar ni a avisar: se termina en su pantalla.
      writeDraft(kind, groupId, user, {
        ...draft,
        groups: kept.groups,
        picks: kept.picks,
        data: null,
      });
      return notice('unfinished', target);
    }
  }
  try {
    if (data) await submitBracket(kind, groupId, user, data);
  } catch (error) {
    const current = readJsonDraft(kind, groupId, user) as BracketDraft | undefined;
    const open = owned.has(draftKey(kind, groupId, user));
    if (kind !== 'custom' || !isApiError(error, 400) || !current || open) throw error;
    // El administrador ha cambiado los cruces: así no entrará nunca. Lo elegido se revisa en su pantalla.
    writeDraft(kind, groupId, user, { ...current, data: null });
    return notice('changed', target);
  }
  if (kept?.touched) await notice(kept.lost ? 'lost' : 'kept', target);
}

const readMatchday = (groupId: string, user: string): Draft => {
  try {
    return parseDraft(readDraft('matchday', groupId, user)) ?? {};
  } catch {
    return {};
  }
};

/** Una elección por jornada: cambia qué se envía y qué queda guardado. Sin saberlo no se envía nada. */
const isSurvivorLeague = async (groupId: string) =>
  (
    await queryClient.fetchQuery({
      queryKey: queryKeys.group(groupId),
      queryFn: () => fetchGroup(groupId),
    })
  ).poolFormat === 'SURVIVOR';

/**
 * Apunta en los partidos ya pedidos lo que el servidor acaba de guardar. Una petición de antes de guardar llegaría
 * sin ello: se corta, y dice si la había, para pedir otra.
 */
export async function markSent(
  client: QueryClient,
  groupId: string,
  items: MatchdayPredictionInput[],
  survivor: boolean,
): Promise<boolean> {
  const queryKey = queryKeys.matchdayFixtures(groupId);
  const cut = client.isFetching({ queryKey }) > 0;
  await client.cancelQueries({ queryKey });
  client.setQueriesData({ queryKey }, withSent(items, survivor));
  return cut;
}

async function sendMatchday({ groupId, user, check }: Sending) {
  const write = (draft: Draft) => {
    // Superviviente: los huecos que dejó cambiar de partido no hace falta guardarlos.
    const empty = Object.values(draft).every(
      (pick) => !hasPrediction(pick) && !pick.homeScore && !pick.awayScore,
    );
    if (empty) removeDraft('matchday', groupId, user);
    else writeDraft('matchday', groupId, user, draft);
  };
  let lost = 0;
  let removed = 0;
  let eliminated = false;
  const send = async () => {
    if (unsentCount(readMatchday(groupId, user)) === 0) return;
    const [season, survivor] = await Promise.all([
      fetchMatchdayFixtures(groupId, ''),
      isSurvivorLeague(groupId),
    ]);
    check();
    if (season.length === 0) return;
    const open = sendableDraft(season, readMatchday(groupId, user), { survivor, eliminated });
    const refresh = () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.matchdayFixtures(groupId) });
    write(open.draft);
    lost += open.discarded;
    removed += open.removed ?? 0;
    if (open.rejected) toast.dismiss(SURVIVOR_UNDO);
    open.rejected?.forEach((text) => toast.error(text));
    if (open.overridden > 0) toast(OVERRIDDEN_TEXT, { id: 'overridden' });
    const items = buildSubmission(season, open.draft);
    if (items.length === 0) {
      // Manda lo del servidor, que puede no ser lo que se pidió la última vez.
      void refresh();
      return;
    }
    for (let from = 0; from < items.length; from += MAX_PER_REQUEST) {
      const part = items.slice(from, from + MAX_PER_REQUEST);
      await submitMatchdayPredictions(groupId, part);
      check();
      write(withoutSaved(readMatchday(groupId, user), part));
      await markSent(queryClient, groupId, part, survivor);
      void refresh();
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(groupId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.myLeagueSummaries() });
  };
  try {
    try {
      await send();
    } catch (error) {
      const twoPicks = isApiError(error, 400);
      if (!twoPicks && !isApiError(error, 409)) throw error;
      // O se cerró un partido justo entonces (sin él, el resto se puede enviar) o la liga entera. En
      // superviviente, el borrador puede traer dos elecciones de una jornada u otra que ya no se admite.
      const league = await fetchGroup(groupId);
      check();
      const survivor = league.poolFormat === 'SURVIVOR';
      if (twoPicks && !survivor) throw error;
      if (survivor) {
        eliminated = (await fetchSurvivorStatus(groupId)).eliminated;
        check();
      }
      if (league.isLocked) {
        lost += unsentCount(readMatchday(groupId, user));
        removeDraft('matchday', groupId, user);
      } else await send();
    }
  } finally {
    if (lost > 0) toast.error(discardedText(lost, removed));
  }
}

export const readRaceDrafts = (raw: string | null): RaceDrafts => {
  try {
    const parsed: unknown = JSON.parse(raw ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as RaceDrafts) : {};
  } catch {
    return {};
  }
};

/** Cambia (o quita, con `undefined`) la predicción pendiente de un Gran Premio. */
function putRaceDraft(groupId: string, user: string, gpId: number, draft: RaceDraft | undefined) {
  const drafts = readRaceDrafts(readDraft('race', groupId, user));
  if (draft) drafts[gpId] = draft;
  else delete drafts[gpId];
  if (Object.keys(drafts).length > 0) writeDraft('race', groupId, user, drafts);
  else removeDraft('race', groupId, user);
  changed();
}

const raceDraftOf = (groupId: string, user: string, gpId: number) =>
  readRaceDrafts(readDraft('race', groupId, user))[gpId] as RaceDraft | undefined;

/** Deja pendiente de enviar la predicción de un Gran Premio. `saved`: la que hay en el servidor. */
export function writeRaceDraft(
  groupId: string,
  user: string,
  gpId: number,
  pick: GrandPrixPicks,
  saved: GrandPrixPicks | null,
) {
  const { base = saved, sent } = raceDraftOf(groupId, user, gpId) ?? {};
  putRaceDraft(groupId, user, gpId, { base, sent, pick, ...chosenNow() });
}

/** Guarda la predicción pendiente de un Gran Premio; si el servidor no la admite, se descarta. */
export async function submitRace(
  groupId: string,
  user: string,
  gpId: number,
  pick: GrandPrixPicks,
): Promise<void> {
  const draft = raceDraftOf(groupId, user, gpId);
  if (draft) putRaceDraft(groupId, user, gpId, { ...draft, sent: [...(draft.sent ?? []), pick] });
  try {
    const board = await saveGrandPrixPick(groupId, gpId, { ...pick, ...lateChoice(draft) });
    queryClient.setQueryData(queryKeys.grandPrix(groupId, user), board);
    void queryClient.invalidateQueries({ queryKey: queryKeys.myLeagueSummaries() });
    // Mientras se guardaba se pudo pedir guardar otra: esa sigue pendiente.
    const current = raceDraftOf(groupId, user, gpId);
    if (current && samePick(current.pick, pick)) putRaceDraft(groupId, user, gpId, undefined);
    else if (current)
      putRaceDraft(groupId, user, gpId, { ...current, base: pick, sent: undefined });
  } catch (error) {
    if (isApiError(error, 400) || isApiError(error, 409))
      putRaceDraft(groupId, user, gpId, undefined);
    throw error;
  }
}

async function sendRaces({ groupId, user, check }: Sending) {
  const board = await fetchGrandPrixBoard(groupId);
  check();
  for (const id of Object.keys(readRaceDrafts(readDraft('race', groupId, user))).map(Number)) {
    const draft = raceDraftOf(groupId, user, id);
    const gp = board.grandsPrix.find((item) => item.id === id);
    if (!draft) continue;
    const saved = gp?.pick ?? null;
    const known =
      [draft.base, ...(draft.sent ?? [])].some((pick) => samePick(saved, pick)) ||
      chosenLater(draft, gp?.pickChosenAt);
    // Ya está guardada, o se eligió más tarde desde otro dispositivo: manda la del servidor.
    if (!gp || samePick(saved, draft.pick) || !known) {
      if (!gp) toast.error('Una predicción no se guardó: esa carrera ya no está en la liga.');
      else if (!known) toast(OVERRIDDEN_TEXT, { id: 'overridden' });
      putRaceDraft(groupId, user, id, undefined);
      continue;
    }
    check();
    try {
      await submitRace(groupId, user, id, draft.pick);
      toast.success(`Predicción del ${gp.name} guardada`, { id: `gp-${id}` });
    } catch (error) {
      if (!isApiError(error, 400) && !isApiError(error, 409)) throw error;
      toast.error(errorMessage(error, 'No se pudo guardar la predicción'));
    }
  }
}

async function sendDraft(kind: UnsentDraftKind, target: Sending) {
  if (kind === 'matchday') return sendMatchday(target);
  if (kind === 'race') return sendRaces(target);
  try {
    await sendBracket(kind, target);
  } catch (error) {
    // Cerrada mientras no había red: se dice con el mensaje del servidor.
    if (isApiError(error, 409)) toast.error(error.message, { id: `closed-${target.groupId}` });
    throw error;
  }
}

const DRAFT_KEY = /^draft_(matchday|custom|knockout|zones|race)_u(.+)_g(.+)$/;

/** Los borradores de `userId`. Los de otras cuentas del dispositivo no se tocan. */
const draftsOf = (userId: string) =>
  safeLocal.keys().flatMap((key) => {
    const [, kind, user, groupId] = DRAFT_KEY.exec(key) ?? [];
    return user === userId ? [{ key, kind: kind as UnsentDraftKind, groupId }] : [];
  });

/** Falla si desde ahora cambia la sesión. */
function sessionCheck(userId: string) {
  const session = safeLocal.getItem(SESSION_REVISION_KEY);
  return () => {
    const now = useAppStore.getState();
    if (
      !now.isAuthenticated ||
      now.userId !== userId ||
      safeLocal.getItem(SESSION_REVISION_KEY) !== session
    )
      throw new Error('La sesión ha cambiado');
  };
}

/**
 * Al volver la red con el cuadro abierto: mira antes qué hay en el servidor, porque lo de la pantalla es de
 * antes del corte, y envía el borrador si sigue valiendo.
 */
export function resendBracket(kind: BracketDraftKind, groupId: string, user: string): void {
  const key = draftKey(kind, groupId, user);
  const check = sessionCheck(user);
  const before = Promise.resolve(sending.get(key)).catch(() => undefined);
  trackDraft(
    key,
    before.then(async () => {
      // A medias no se envía, pero la pantalla vuelve a abrirse con lo guardado al día.
      await whileOnline(savedPrediction(groupId));
      await sendDraft(kind, { groupId, user, check });
    }),
  ).catch(wentOffline);
}

/**
 * El servidor no encuentra la liga o no deja entrar. Solo si de verdad ya no es suya se da por perdido, y se
 * dice; un 404 suelto (un despliegue, una versión vieja) no borra nada.
 */
async function dropIfLeft(key: string, groupId: string, check: () => void) {
  const mine = await queryClient.fetchQuery({ ...myGroupsQuery(true), staleTime: 0 });
  if (mine.some((league) => String(league.id) === groupId)) return;
  check();
  safeLocal.removeItem(key);
  toast.error('Lo que faltaba por enviar no se guardó: ya no estás en esa liga.', { id: 'left' });
}

const RETRY_MS = 60_000;
const MAX_RETRY_MS = 30 * 60_000;
let retry: ReturnType<typeof setTimeout> | undefined;
/** Vueltas seguidas sin respuesta del servidor. */
let failures = 0;
let failed = false;

/** El servidor no contesta o pide esperar: se vuelve a probar solo, sin tener que abrir otra vez la app. */
function retryLater(error: unknown) {
  if (isApiError(error) && (error.status === 0 || error.status === 429 || error.status >= 500))
    failed = true;
}

/** Cada vez se espera el doble. Con la app oculta no se prueba: al volver a ella se envía al momento. */
function scheduleRetry() {
  clearTimeout(retry);
  if (!failed) {
    failures = 0;
    return;
  }
  const wait = Math.min(RETRY_MS * 2 ** failures++, MAX_RETRY_MS);
  retry = setTimeout(() => {
    if (!document.hidden) void sendPendingDrafts();
  }, wait);
}

/** Ha vuelto la red o la pantalla: se prueba ya y la espera empieza de cero. */
function sendNow() {
  failures = 0;
  void sendPendingDrafts();
}

let running: Promise<void> | null = null;
let again = false;

async function sendAll(): Promise<void> {
  const { isAuthenticated, isDemoMode, userId } = useAppStore.getState();
  if (!isAuthenticated || isDemoMode || !userId || !onlineManager.isOnline()) return;
  if (!hasUnsentDrafts(userId)) return;
  // De quién es la sesión lo dice el servidor, no lo que recuerde el dispositivo.
  const check = sessionCheck(userId);
  const me = await fetchMe();
  if (String(me.userId) !== userId) return;
  for (const { key, kind, groupId } of draftsOf(userId)) {
    // Lo cambiado mientras la pantalla guardaba sale en cuanto acabe ese envío.
    if (!owned.has(key)) await draftInFlight(key)?.catch(() => undefined);
    if (owned.has(key) || sending.has(key)) continue;
    check();
    try {
      // Los cuadros apuntan su propio envío; así también cuenta lo que se consulta antes.
      await trackDraft(key, sendDraft(kind, { groupId, user: userId, check }));
    } catch (error) {
      // Sin red no hay más que intentar; con otro fallo, el borrador espera a la próxima vez.
      if (wentOffline(error)) return;
      if (isApiError(error, 403) || isApiError(error, 404)) await dropIfLeft(key, groupId, check);
      else retryLater(error);
    }
  }
}

/** Envía los borradores de la cuenta que ha entrado, salvo los de la pantalla abierta. */
export function sendPendingDrafts(): Promise<void> {
  again = Boolean(running);
  running ??= (async () => {
    try {
      do {
        again = false;
        failed = false;
        await sendAll();
      } while (again);
    } catch (error) {
      if (!wentOffline(error)) retryLater(error);
    } finally {
      running = null;
      scheduleRetry();
    }
  })();
  return running;
}

onlineManager.subscribe((online) => {
  if (online) sendNow();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sendNow();
});
