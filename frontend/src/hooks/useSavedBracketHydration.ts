import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMyPredictions, getAuthToken } from '../services/api';
import { readGroupsDraft, readJsonDraft, readThirdsDraft, writeDraft } from '../utils/drafts';
import {
  extractGroupsFromR32,
  hasValidGroupSelections,
  normalizeGroupsDraft,
  reconstructBracketState,
  storedFirstRound,
  type GroupSelection,
} from '../utils/bracketDraft';
import { isEmptyBracket } from '../utils/bracketEditor';
import { firstRoundOf } from '../utils/bracketTransitions';
import { defaultBracketState, type BracketState } from '../store/useAppStore';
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
 * Lo que hay ahora en el editor y su borrador. Se apunta al guardar y al volcar lo del servidor: si después
 * sigue igual, en este dispositivo no hay nada sin guardar.
 */
export const bracketContent = (bracket: BracketState, groupId: string, userId: string) =>
  JSON.stringify([
    bracket,
    readGroupsDraft(groupId, userId),
    readThirdsDraft(groupId, userId) ?? null,
  ]);

/** Si en este dispositivo los grupos y los terceros siguen como la última vez que se guardó o se volcó. */
function groupsUntouched(groupId: string, userId: string): boolean {
  const saved = readJsonDraft('bracketsaved', groupId, userId);
  if (typeof saved !== 'string') return false;
  try {
    const [, ...groups] = JSON.parse(saved) as unknown[];
    const [, ...current] = JSON.parse(bracketContent(defaultBracketState, groupId, userId));
    return JSON.stringify(groups) === JSON.stringify(current);
  } catch {
    return false;
  }
}

/** Si el cuadro sale de los grupos y terceros del borrador local; sin borrador no hay nada que contradiga. */
function comesFromDraftGroups(
  bracket: BracketState,
  groupId: string,
  userId: string,
  format: TournamentFormat,
): boolean {
  const { groups, thirds } = extractGroupsFromR32(
    firstRoundOf(bracket),
    {},
    bracket.topologyVersion,
    format,
  );
  const draftGroups = readGroupsDraft(groupId, userId);
  const draftThirds = readThirdsDraft(groupId, userId);
  return (
    (!hasValidGroupSelections(draftGroups) ||
      Object.entries(groups).every(
        ([group, { first, second }]) =>
          (!first || draftGroups[group]?.first === first) &&
          (!second || draftGroups[group]?.second === second),
      )) &&
    (!draftThirds ||
      (draftThirds.length === thirds.length && thirds.every((team) => draftThirds.includes(team))))
  );
}

/**
 * Vuelca al editor la porra ya guardada de la liga, una sola vez por liga y usuario: volver a
 * hidratar pisaría lo que el usuario lleva editado. Un borrador local sin guardar manda; una copia de lo que
 * ya se guardó, no: pudo cambiarse después desde otro dispositivo.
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

    fetchMyPredictions()
      .then((predictions) => {
        settled = true;
        if (!cancelled) setFailedScope(null);
        // Si ha cambiado la liga mientras llegaba la respuesta, no es de esta liga.
        if (cancelled || !Array.isArray(predictions)) return;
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

        let norm = normalizeGroupsDraft(currentData.groups);
        let normThirds = Array.isArray(currentData.thirds) ? currentData.thirds : [];
        const firstRound = storedFirstRound(currentData, format);
        if (!hasValidGroupSelections(norm) && firstRound) {
          const extracted = extractGroupsFromR32(
            firstRound,
            latest.groupOdds,
            currentData.topologyVersion,
            format,
          );
          norm = extracted.groups;
          if (normThirds.length === 0) normThirds = extracted.thirds;
        }

        // Un borrador local sin guardar manda sobre lo que hay en el servidor.
        const hasGroups = hasValidGroupSelections(readGroupsDraft(groupId, userId));
        const hasThirds = readThirdsDraft(groupId, userId) !== undefined;
        const emptyBracket = isEmptyBracket(latest.bracketState);
        const replace =
          (emptyBracket && ((!hasGroups && !hasThirds) || groupsUntouched(groupId, userId))) ||
          readJsonDraft('bracketsaved', groupId, userId) ===
            bracketContent(latest.bracketState, groupId, userId);
        const hydrated = reconstructBracketState(currentData, format);
        // Con los grupos cambiados aquí y sin pasar aún al cuadro, el guardado ya no sale de ellos: se sigue
        // por los grupos, que es donde se dejó.
        if (
          hydrated &&
          !replace &&
          emptyBracket &&
          latest.playsGroups &&
          !comesFromDraftGroups(hydrated, groupId, userId, format)
        )
          return;
        if (hasValidGroupSelections(norm) && (replace || !hasGroups)) {
          latest.setSavedGroupsDraft(norm);
          writeDraft('groups', groupId, userId, norm);
        }
        if (normThirds.length > 0 && (replace || !hasThirds)) {
          latest.setSavedThirdsDraft(normThirds);
          writeDraft('advancing', groupId, userId, normThirds);
        }
        if (hydrated && (replace || emptyBracket)) {
          setBracketState(hydrated);
          if (replace)
            writeDraft('bracketsaved', groupId, userId, bracketContent(hydrated, groupId, userId));
        }
      })
      .catch((err) => {
        settled = true;
        // Sin respuesta no se ha hidratado nada: se reintentará la próxima vez.
        if (hydratedScopeRef.current === scope) hydratedScopeRef.current = null;
        console.error(err);
        if (!cancelled) setFailedScope(scope);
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
    retry: useCallback(() => setAttempt((value) => value + 1), []),
  };
}
