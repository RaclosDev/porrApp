import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMyPredictions, getAuthToken } from '../services/api';
import { bracketToShow, markBracketSaved } from '../utils/bracketEdits';
import { confirmAction } from '../utils/confirmAction';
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
import type { GroupOdds, PredictionSummary, TournamentFormat } from '../types/api';

interface HydrationInput {
  isAuthenticated: boolean;
  activeGroupId: string;
  userId: string;
  userName: string;
  topScorer: string;
  bracketState: BracketState;
  groupOdds: GroupOdds | undefined;
  /** Forma del torneo de la liga, o `null` mientras no se sabe: hasta entonces no se vuelca nada. */
  format: TournamentFormat | null;
  /** La porra incluye la fase de grupos: el cuadro sale de ella. */
  playsGroups: boolean;
  /** Con el plazo cerrado ya no hay nada que editar. */
  isLocked: boolean;
  participantsHashes: PredictionSummary[];
  setBracketState: (state: BracketState) => void;
  setTopScorer: (scorer: string) => void;
  setUserName: (name: string) => void;
  setPredictionName: (update: (previous: string) => string) => void;
  setSavedPredictionId: (id: string | null) => void;
  setSavedGroupsDraft: (groups: Record<string, GroupSelection>) => void;
  setSavedThirdsDraft: (thirds: string[]) => void;
}

/**
 * Vuelca al editor la porra ya guardada de la liga, una sola vez por liga y usuario: volver a
 * hidratar pisaría lo que el usuario lleva editado. Qué manda, lo guardado o lo de aquí: `bracketToShow`.
 */
export function useSavedBracketHydration(input: HydrationInput) {
  const { isAuthenticated, activeGroupId, userId, setBracketState, setTopScorer, setUserName } =
    input;
  const format = input.format;

  // Valores que la hidratación consulta al llegar la respuesta, sin volver a lanzarla.
  const latestRef = useRef(input);
  useEffect(() => {
    latestRef.current = input;
  });

  // Liga (y usuario) cuya porra guardada no se ha podido pedir: el editor vacío la pisaría.
  const [failedScope, setFailedScope] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Liga (y usuario) de la que ya se sabe qué enseñar: hasta entonces no se puede tocar nada.
  const [readyScope, setReadyScope] = useState<string | null>(null);

  // Liga (y usuario) cuya porra guardada ya se ha volcado al editor.
  const hydratedScopeRef = useRef<string | null>(null);

  useEffect(() => {
    if (!(isAuthenticated || Boolean(getAuthToken())) || !activeGroupId || !format) return;
    const scope = `${userId}:${activeGroupId}`;
    if (hydratedScopeRef.current === scope) return;
    hydratedScopeRef.current = scope;
    const groupId = activeGroupId;
    let cancelled = false;
    let settled = false;

    const show = async (predictions: PredictionSummary[]) => {
      const latest = latestRef.current;
      let current = predictions.find((b) => b.groupId?.toString() === groupId);
      if (!current && latest.participantsHashes.length > 0) {
        if (userId) {
          current = latest.participantsHashes.find((p) => p.userId?.toString() === userId);
        } else if (latest.userName) {
          const matches = latest.participantsHashes.filter(
            (p) =>
              p.userId == null &&
              p.participantName?.toLowerCase() === latest.userName.toLowerCase(),
          );
          if (matches.length === 1) current = matches[0];
        }
      }
      if (!current) return;

      latest.setSavedPredictionId(current.key || null);
      if (current.participantName && !latest.userName) setUserName(current.participantName);
      const predictionTitle = current.predictionName;
      if (predictionTitle) latest.setPredictionName((prev) => prev || predictionTitle);
      const currentData = current.data;
      if (!currentData) return;
      if (currentData.scorer && !latest.topScorer) setTopScorer(currentData.scorer);

      let groups = normalizeGroupsDraft(currentData.groups);
      let thirds = Array.isArray(currentData.thirds) ? currentData.thirds : [];
      const firstRound = storedFirstRound(currentData, format);
      if (!hasValidGroupSelections(groups) && firstRound) {
        const extracted = extractGroupsFromR32(
          firstRound,
          latest.groupOdds,
          currentData.topologyVersion,
          format,
        );
        groups = extracted.groups;
        if (thirds.length === 0) thirds = extracted.thirds;
      }
      const bracket =
        reconstructBracketState(currentData, format) ??
        getDefaultBracketState(currentData.topologyVersion, format);

      const shown = latest.isLocked
        ? 'saved'
        : bracketToShow(
            {
              bracket: latest.bracketState,
              groups: readGroupsDraft(groupId, userId),
              thirds: readThirdsDraft(groupId, userId) ?? thirds,
            },
            { bracket, groups, thirds },
            { savedAt: current.chosenAt, playsGroups: latest.playsGroups, groupId, userId },
          );
      const useSaved =
        shown === 'saved' ||
        (shown === 'ask' &&
          (await confirmAction({
            title: '¿Usar tu porra guardada?',
            message: 'En este dispositivo hay otra distinta sin guardar.',
            confirmLabel: 'Usar la guardada',
            cancelLabel: 'Seguir con la de aquí',
          })));
      if (cancelled || !useSaved) return;

      const hasGroups = hasValidGroupSelections(groups);
      if (hasGroups) writeDraft('groups', groupId, userId, groups);
      else removeDraft('groups', groupId, userId);
      if (hasGroups || thirds.length > 0) writeDraft('advancing', groupId, userId, thirds);
      else removeDraft('advancing', groupId, userId);
      markBracketSaved(groupId, userId);
      latest.setSavedGroupsDraft(hasGroups ? groups : {});
      latest.setSavedThirdsDraft(thirds);
      setBracketState(bracket);
    };

    fetchMyPredictions()
      .then(async (predictions) => {
        // Si ha cambiado la liga mientras llegaba la respuesta, no es de esta liga.
        if (cancelled) return;
        setFailedScope(null);
        await show(Array.isArray(predictions) ? predictions : []);
        if (cancelled) return;
        settled = true;
        setReadyScope(scope);
      })
      .catch((err) => {
        // Sin respuesta no se ha hidratado nada: se reintentará la próxima vez.
        if (cancelled) return;
        settled = true;
        hydratedScopeRef.current = null;
        console.error(err);
        setFailedScope(scope);
      });

    return () => {
      cancelled = true;
      // Una petición cortada a medias no cuenta como hidratada.
      if (!settled && hydratedScopeRef.current === scope) hydratedScopeRef.current = null;
    };
  }, [
    userId,
    activeGroupId,
    isAuthenticated,
    format,
    setBracketState,
    setTopScorer,
    setUserName,
    attempt,
  ]);

  return {
    /** No se sabe si hay una porra guardada: la petición ha fallado. */
    failed: failedScope === `${userId}:${activeGroupId}`,
    /** Aún no se sabe qué hay guardado: lo que se tocara ahora lo taparía. */
    pending:
      (isAuthenticated || Boolean(getAuthToken())) &&
      Boolean(activeGroupId) &&
      readyScope !== `${userId}:${activeGroupId}`,
    retry: useCallback(() => setAttempt((value) => value + 1), []),
  };
}
