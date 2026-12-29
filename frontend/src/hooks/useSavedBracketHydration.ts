import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMyPredictions, getAuthToken } from '../services/api';
import {
  bracketToShow,
  hasBracketEdits,
  keepBracketOver,
  leaveBracketUnanswered,
  markBracketSaved,
  readBracketExtra,
  savesBehind,
  type BracketExtra,
} from '../utils/bracketEdits';
import { askChoice } from '../utils/confirmAction';
import { readGroupsDraft, readThirdsDraft, removeDraft, writeDraft } from '../utils/drafts';
import {
  extractGroupsFromR32,
  hasValidGroupSelections,
  normalizeGroupsDraft,
  reconstructBracketState,
  storedFirstRound,
  type GroupSelection,
} from '../utils/bracketDraft';
import { getDefaultBracketState, type BracketState } from '../store/useAppStore';
import type { GroupOdds, PredictionData, PredictionSummary, TournamentFormat } from '../types/api';

interface HydrationInput {
  isAuthenticated: boolean;
  activeGroupId: string;
  userId: string;
  userName: string;
  topScorer: string;
  predictionName: string;
  bracketState: BracketState;
  groupOdds: GroupOdds | undefined;
  /** Forma del torneo de la liga, o `null` mientras no se sabe: hasta entonces no se vuelca nada. */
  format: TournamentFormat | null;
  /** La porra incluye la fase de grupos: el cuadro sale de ella. */
  playsGroups: boolean;
  /** Con el plazo cerrado no se edita, pero lo de aquí se conserva por si la liga reabre. */
  isLocked: boolean;
  participantsHashes: PredictionSummary[];
  /** La porra guardada según «mis predicciones», que se vuelve a pedir si cambia en otro dispositivo. */
  latestSaved: PredictionSummary | undefined;
  /** Hay algo tocado en esta pantalla sin guardar, o guardándose. */
  busy: boolean;
  setBracketState: (state: BracketState) => void;
  setTopScorer: (scorer: string) => void;
  setUserName: (name: string) => void;
  setPredictionName: (update: (previous: string) => string) => void;
  setSavedPredictionId: (id: string | null) => void;
  setSavedGroupsDraft: (groups: Record<string, GroupSelection>) => void;
  setSavedThirdsDraft: (thirds: string[]) => void;
}

/** Fecha de un guardado: lo distingue de los demás. Cero, si es de antes de apuntarse. */
const savedAtOf = (saved: PredictionSummary) => saved.chosenAt ?? 0;

/** La porra guardada del usuario en la liga. */
function ownPrediction(
  predictions: PredictionSummary[],
  groupId: string,
  { userId, userName, participantsHashes }: HydrationInput,
): PredictionSummary | undefined {
  const own = predictions.find((b) => b.groupId?.toString() === groupId);
  if (own || participantsHashes.length === 0) return own;
  if (userId) return participantsHashes.find((p) => p.userId?.toString() === userId);
  if (!userName) return undefined;
  const matches = participantsHashes.filter(
    (p) => p.userId == null && p.participantName?.toLowerCase() === userName.toLowerCase(),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/** Lo guardado, en la forma del editor. */
function savedWork(saved: PredictionSummary, data: PredictionData, input: HydrationInput) {
  const format = input.format ?? undefined;
  let groups = normalizeGroupsDraft(data.groups);
  let thirds = Array.isArray(data.thirds) ? data.thirds : [];
  const firstRound = storedFirstRound(data, format);
  if (!hasValidGroupSelections(groups) && firstRound) {
    const extracted = extractGroupsFromR32(
      firstRound,
      input.groupOdds,
      data.topologyVersion,
      format,
    );
    groups = extracted.groups;
    if (thirds.length === 0) thirds = extracted.thirds;
  }
  const bracket =
    reconstructBracketState(data, format) ?? getDefaultBracketState(data.topologyVersion, format);
  return { bracket, groups, thirds, scorer: data.scorer ?? '', name: saved.predictionName ?? '' };
}

/**
 * Vuelca al editor la porra ya guardada de la liga al abrirlo, y cuando cambia en otro dispositivo sin
 * que aquí haya nada por guardar. Qué manda, lo guardado o lo de aquí: `bracketToShow`.
 */
export function useSavedBracketHydration(input: HydrationInput) {
  const { isAuthenticated, activeGroupId, userId, format, latestSaved, busy } = input;

  // Valores que se consultan al llegar la respuesta, sin volver a pedirla.
  const latestRef = useRef(input);
  useEffect(() => {
    latestRef.current = input;
  });

  const scope = `${userId}:${activeGroupId}`;
  // Al cerrarse o reabrirse la liga se vuelve a mirar qué hay guardado.
  const view = `${scope}:${input.isLocked}`;
  // Liga (y usuario) en pantalla; ninguna si se ha salido: una respuesta tardía no es de lo que se ve.
  const shownScopeRef = useRef<string | null>(null);
  useEffect(() => {
    shownScopeRef.current = scope;
    return () => {
      shownScopeRef.current = null;
    };
  }, [scope]);

  /** Guardados en los que se apoya lo que hay en pantalla: otra pestaña puede haber cambiado el borrador. */
  const savesRef = useRef<number[]>([]);

  // Liga (y usuario) cuya porra guardada no se ha podido pedir: el editor vacío la pisaría.
  const [failedScope, setFailedScope] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Liga (y usuario) de la que ya se sabe qué enseñar: hasta entonces no se puede tocar nada.
  const [readyView, setReadyView] = useState<string | null>(null);

  const [unsentScope, setUnsentScope] = useState<string | null>(null);

  // Liga (y usuario) cuya porra guardada ya se ha volcado al editor.
  const hydratedViewRef = useRef<string | null>(null);

  /** Decide y pone lo que se enseña, entero. `extra`: el pichichi y el nombre de aquí. */
  const settle = useCallback(
    async (
      saved: PredictionSummary,
      groupId: string,
      extra: Partial<BracketExtra> | null | undefined,
      active: () => boolean,
      conflict = false,
    ): Promise<'same' | 'saved' | 'local' | 'unanswered' | null> => {
      const latest = latestRef.current;
      const { userId } = latest;
      latest.setSavedPredictionId(saved.key || null);
      if (saved.participantName && !latest.userName) latest.setUserName(saved.participantName);
      const savedAt = savedAtOf(saved);
      if (!saved.data) {
        latest.setPredictionName((prev) => prev || saved.predictionName || '');
        savesRef.current = [savedAt];
        return 'local';
      }
      const work = savedWork(saved, saved.data, latest);
      const shown = bracketToShow(
        {
          bracket: latest.bracketState,
          groups: readGroupsDraft(groupId, userId),
          thirds: readThirdsDraft(groupId, userId) ?? work.thirds,
          scorer: extra?.scorer ?? '',
          name: extra?.name ?? '',
        },
        work,
        { savedAt: saved.chosenAt, playsGroups: latest.playsGroups, groupId, userId, conflict },
      );
      const unsent = latest.isLocked && shown !== 'saved';
      setUnsentScope(unsent && hasBracketEdits(groupId, userId) ? `${userId}:${groupId}` : null);
      if (unsent) return null;
      // Desde antes de preguntar: si se cierra la app sin contestar, se vuelve a preguntar.
      if (shown === 'ask') leaveBracketUnanswered(groupId, userId);
      const useSaved =
        shown === 'ask'
          ? await askChoice({
              title: '¿Usar tu porra guardada?',
              message: 'En este dispositivo hay otra distinta sin guardar.',
              confirmLabel: 'Usar la guardada',
              cancelLabel: 'Seguir con la de aquí',
            })
          : shown === 'saved';
      if (!active()) return null;

      if (!useSaved) {
        if (shown === 'ask' && useSaved === false) keepBracketOver(groupId, userId, [savedAt]);
        savesRef.current = savesBehind(groupId, userId);
        latest.setTopScorer(extra?.scorer || work.scorer);
        latest.setPredictionName((prev) => extra?.name || prev || work.name);
        return useSaved === null ? 'unanswered' : 'local';
      }

      const hasGroups = hasValidGroupSelections(work.groups);
      if (hasGroups) writeDraft('groups', groupId, userId, work.groups);
      else removeDraft('groups', groupId, userId);
      if (hasGroups || work.thirds.length > 0)
        writeDraft('advancing', groupId, userId, work.thirds);
      else removeDraft('advancing', groupId, userId);
      removeDraft('bracketextra', groupId, userId);
      savesRef.current = [savedAt];
      markBracketSaved(groupId, userId, savesRef.current);
      latest.setSavedGroupsDraft(hasGroups ? work.groups : {});
      latest.setSavedThirdsDraft(work.thirds);
      latest.setTopScorer(work.scorer);
      latest.setPredictionName((prev) => work.name || prev);
      latest.setBracketState(work.bracket);
      return shown === 'saved' ? 'same' : 'saved';
    },
    [],
  );

  useEffect(() => {
    if (!(isAuthenticated || Boolean(getAuthToken())) || !activeGroupId || !format) return;
    if (hydratedViewRef.current === view) return;
    hydratedViewRef.current = view;
    const groupId = activeGroupId;
    let cancelled = false;
    let settled = false;

    fetchMyPredictions()
      .then(async (predictions) => {
        // Si ha cambiado la liga mientras llegaba la respuesta, no es de esta liga.
        if (cancelled) return;
        setFailedScope(null);
        const latest = latestRef.current;
        const own = Array.isArray(predictions) ? predictions : [];
        const saved = ownPrediction(own, groupId, latest);
        const extra = readBracketExtra(groupId, userId);
        if (saved) await settle(saved, groupId, extra, () => !cancelled);
        else {
          savesRef.current = savesBehind(groupId, userId);
          if (extra?.scorer) latest.setTopScorer(extra.scorer);
          if (extra?.name) latest.setPredictionName((prev) => prev || extra.name);
        }
        if (cancelled) return;
        settled = true;
        setReadyView(view);
      })
      .catch((err) => {
        // Sin respuesta no se ha hidratado nada: se reintentará la próxima vez.
        if (cancelled) return;
        settled = true;
        hydratedViewRef.current = null;
        console.error(err);
        setFailedScope(scope);
      });

    return () => {
      cancelled = true;
      // Una petición cortada a medias no cuenta como hidratada.
      if (!settled && hydratedViewRef.current === view) hydratedViewRef.current = null;
    };
  }, [scope, view, userId, activeGroupId, isAuthenticated, format, settle, attempt]);

  // Guardada desde otro dispositivo con esta pantalla abierta: sin nada por guardar aquí, se enseña.
  useEffect(() => {
    if (readyView !== view || busy || !latestSaved?.data) return;
    if (String(latestSaved.groupId) !== activeGroupId) return;
    if (hasBracketEdits(activeGroupId, userId)) return;
    if (savesRef.current.some((at) => at >= savedAtOf(latestSaved))) return;
    void settle(latestSaved, activeGroupId, null, () => shownScopeRef.current === scope);
  }, [readyView, view, scope, busy, latestSaved, activeGroupId, userId, settle]);

  /**
   * El servidor no ha aceptado el envío. `null`: no es porque haya otro guardado; si lo es, se pregunta
   * cuál vale y queda puesto.
   */
  const resolveConflict = useCallback(
    async (groupId: string) => {
      const sentScope = `${userId}:${groupId}`;
      const active = () => shownScopeRef.current === sentScope;
      const saved = (await fetchMyPredictions()).find((b) => b.groupId?.toString() === groupId);
      if (!active() || !saved?.data || savesRef.current.includes(savedAtOf(saved))) return null;
      const { topScorer, predictionName } = latestRef.current;
      return settle(saved, groupId, { scorer: topScorer, name: predictionName }, active, true);
    },
    [userId, settle],
  );

  return {
    /** No se sabe si hay una porra guardada: la petición ha fallado. */
    failed: failedScope === scope,
    /** Aún no se sabe qué hay guardado: lo que se tocara ahora lo taparía. */
    pending:
      (isAuthenticated || Boolean(getAuthToken())) && Boolean(activeGroupId) && readyView !== view,
    /** Cerrada, y los últimos cambios de aquí no entraron en la porra enviada (un guardado al filo sí puede entrar). */
    unsent: input.isLocked && unsentScope === scope && hasBracketEdits(activeGroupId, userId),
    retry: useCallback(() => setAttempt((value) => value + 1), []),
    savesRef,
    shownScopeRef,
    resolveConflict,
  };
}
