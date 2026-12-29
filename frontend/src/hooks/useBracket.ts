import toast from 'react-hot-toast';
import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBracketDraft } from '../context/AppContext';
import {
  useActiveLeague,
  useLeagueMatches,
  useLeagueRanking,
  useRefreshLeague,
  useSession,
  useTournamentData,
} from '../context/leagueData';
import { createPrediction } from '../services/api';
import {
  advanceBracketWinner,
  firstRoundMatches,
  firstRoundOf,
  replaceR32Team,
} from '../utils/bracketTransitions';
import {
  getDefaultBracketState,
  useAppStore,
  type BracketState,
  type BracketTeam,
} from '../store/useAppStore';
import { errorMessage } from '../utils/errors';
import { dismissUndoToasts, undoToast } from '../utils/undoToast';
import {
  bracketSending,
  markBracketEdited,
  markBracketSaved,
  nextSaveAt,
  type BracketExtra,
} from '../utils/bracketEdits';
import { isApiError } from '../services/apiError';
import type { PredictionSummary } from '../types/api';
import { missingBracketPicks } from '../utils/bracketMissing';
import { celebrate } from '../utils/celebrate';
import { WORLD_CUP_2026_FORMAT } from '../utils/firstKnockoutRound';
import {
  readGroupsDraft,
  readJsonDraft,
  readThirdsDraft,
  removeDraft,
  writeDraft,
} from '../utils/drafts';
import {
  extractGroupsFromR32,
  hasValidGroupSelections,
  type GroupSelection,
} from '../utils/bracketDraft';
import {
  applyGroupStage,
  buildBracketPrediction,
  fillKnownQualifiers,
  hasAnyRealTeam,
  hasShapeOf,
  isEmptyBracket,
  hasIncompleteR32,
  hasPlaceholderSlots,
  knownThirds,
  repeatedInFirstRound,
  officialGroupStatus,
} from '../utils/bracketEditor';
import { useSavedBracketHydration } from './useSavedBracketHydration';

type Side = 'left' | 'right';

/**
 * Estado y acciones del editor del cuadro (grupos, cruces y guardado).
 * @param latestSaved - La porra guardada según «mis predicciones», para enterarse de los cambios.
 */
export function useBracket(latestSaved?: PredictionSummary) {
  const { bracketState, setBracketState, topScorer, setTopScorer } = useBracketDraft();
  const { userName, setUserName, userId, isAuthenticated, activeGroupId } = useSession();
  const { activeGroupPoolFormat, activeGroupPichichi, activeGroupIsLocked, activeGroupLockDate } =
    useActiveLeague();
  const { participantsHashes } = useLeagueRanking();
  const fetchData = useRefreshLeague();
  // Sin forma del servidor, la del Mundial: la de todos los cuadros anteriores.
  const {
    groupOdds,
    groupStandings: officialPoints,
    format = WORLD_CUP_2026_FORMAT,
    loadingFormat = false,
  } = useTournamentData();

  const [predictionName, setPredictionName] = useState('');
  // Guardando la porra: el botón se desactiva y dice «Guardando…» hasta que el servidor contesta.
  const [saving, setSaving] = useState(false);
  const [savedPredictionId, setSavedPredictionId] = useState<string | null>(null);
  // Lo tocado desde la última vez que se guardó: el borrador local no llega a la liga hasta guardar.
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  // Ya se llegó al campeón: si después se vacía algo, se dice. Mientras se rellena, no.
  const [crowned, setCrowned] = useState(false);
  const [savedGroupsDraft, setSavedGroupsDraft] = useState<Record<string, GroupSelection>>(() =>
    readGroupsDraft(activeGroupId, userId),
  );
  const [savedThirdsDraft, setSavedThirdsDraft] = useState<string[] | undefined>(() =>
    readThirdsDraft(activeGroupId, userId),
  );
  // Al cambiar de liga o de usuario, el estado local es de la anterior: se relee de su borrador.
  const draftScope = `${userId}:${activeGroupId}`;
  const [loadedDraftScope, setLoadedDraftScope] = useState(draftScope);
  if (loadedDraftScope !== draftScope) {
    setLoadedDraftScope(draftScope);
    setSavedGroupsDraft(readGroupsDraft(activeGroupId, userId));
    setSavedThirdsDraft(readThirdsDraft(activeGroupId, userId));
    setPredictionName('');
    setSavedPredictionId(null);
    setHasUnsavedChanges(false);
    setCrowned(false);
  }
  const navigate = useNavigate();

  const isKnockoutsOnly = activeGroupPoolFormat === 'KNOCKOUTS_ONLY';
  const { allGames } = useLeagueMatches();
  const thirds = useMemo(
    () => (isKnockoutsOnly ? knownThirds(officialPoints, groupOdds, allGames, format) : {}),
    [isKnockoutsOnly, officialPoints, groupOdds, allGames, format],
  );
  const allTeams = groupOdds
    ? Object.values(groupOdds)
        .flat()
        .map((t) => t.name)
        .filter(Boolean)
    : [];

  // El cuadro vacío es el del torneo de la liga: al saber su forma, sustituye al de otra.
  useEffect(() => {
    if (loadingFormat || hasShapeOf(bracketState, format) || !isEmptyBracket(bracketState)) return;
    setBracketState(getDefaultBracketState(2, format));
  }, [bracketState, format, loadingFormat, setBracketState]);

  useEffect(() => {
    if (!activeGroupId && !isAuthenticated) {
      toast.error('Debes seleccionar o crear una liga antes de rellenar tu porra.');
      navigate('/mis-ligas');
    }
  }, [activeGroupId, navigate, isAuthenticated]);

  const hydration = useSavedBracketHydration({
    isAuthenticated,
    activeGroupId,
    userId,
    userName,
    topScorer,
    predictionName,
    bracketState,
    groupOdds,
    format: loadingFormat ? null : format,
    playsGroups: !isKnockoutsOnly,
    isLocked: activeGroupIsLocked,
    participantsHashes,
    latestSaved,
    busy: hasUnsavedChanges || saving,
    setBracketState,
    setTopScorer,
    setUserName,
    setPredictionName,
    setSavedPredictionId,
    setSavedGroupsDraft,
    setSavedThirdsDraft,
  });

  const { pending: bracketPending, savesRef, shownScopeRef } = hydration;

  // Después de saber qué hay guardado: los clasificados que se ponen solos no son cambios del usuario.
  useEffect(() => {
    if (!isKnockoutsOnly || bracketPending) return;
    // Con la porra ya enviada no se cambia nada: se avisa.
    const refresh = savesRef.current.length === 0;
    const filled = fillKnownQualifiers(bracketState, officialPoints, groupOdds, thirds, refresh);
    if (!filled) return;
    if (isEmptyBracket(bracketState)) markBracketSaved(activeGroupId, userId, savesRef.current);
    setBracketState(filled);
  }, [
    officialPoints,
    groupOdds,
    thirds,
    bracketState,
    setBracketState,
    isKnockoutsOnly,
    bracketPending,
    activeGroupId,
    userId,
    savesRef,
  ]);

  /** Se ha tocado algo: el pichichi y el nombre van con el cuadro, para que valga entero. */
  const markEdited = (extra?: Partial<BracketExtra>) => {
    markBracketEdited(activeGroupId, userId, savesRef.current);
    const current = { scorer: topScorer, name: predictionName, ...extra };
    writeDraft('bracketextra', activeGroupId, userId, current);
    setHasUnsavedChanges(true);
  };

  /** Si el cuadro tiene equipos pero no hay borrador de grupos, lo deduce del cuadro y lo guarda. */
  const storeGroupsFromBracket = useCallback(() => {
    if (!hasShapeOf(bracketState, format)) return;
    const extracted = extractGroupsFromR32(
      firstRoundOf(bracketState),
      groupOdds,
      bracketState.topologyVersion,
      format,
    );
    if (!hasValidGroupSelections(extracted.groups)) return;
    setSavedGroupsDraft(extracted.groups);
    writeDraft('groups', activeGroupId, userId, extracted.groups);
    if (extracted.thirds.length > 0 && readThirdsDraft(activeGroupId, userId) === undefined) {
      setSavedThirdsDraft(extracted.thirds);
      writeDraft('advancing', activeGroupId, userId, extracted.thirds);
    }
  }, [bracketState, groupOdds, format, activeGroupId, userId]);

  useEffect(() => {
    if (hasValidGroupSelections(savedGroupsDraft) || !hasAnyRealTeam(bracketState)) return;
    storeGroupsFromBracket();
  }, [bracketState, savedGroupsDraft, storeGroupsFromBracket]);

  const setR32Team = (teamName: string, side: Side, matchIndex: number, isHome: boolean) => {
    const next = replaceR32Team(bracketState, teamName, side, matchIndex, isHome);
    // Al quitar uno, el hueco pasa directamente al que se sabe que va en él.
    setBracketState(fillKnownQualifiers(next, officialPoints, groupOdds, thirds) ?? next);
    markEdited();
    if (bracketState.champion) setCrowned(true);
  };

  const advanceTeam = (
    team: BracketTeam | null | undefined,
    side: Side | 'center',
    roundIndex: number,
    matchIndex: number,
  ) => {
    const next = advanceBracketWinner(bracketState, team, side, roundIndex, matchIndex);
    setBracketState(next);
    markEdited();
    if (bracketState.champion) setCrowned(true);
    // Quedar con campeón es el hito del cuadro: papelitos una vez por liga.
    if (next.champion && !bracketState.champion) {
      celebrate({ key: `bracket:${activeGroupId}:${userId}:champion` });
    }
  };

  const handleGroupStageComplete = (
    selections: Record<string, GroupSelection>,
    advancingThirds: string[],
  ) => {
    setSavedGroupsDraft(selections);
    setSavedThirdsDraft(advancingThirds);
    setBracketState(applyGroupStage(bracketState, selections, advancingThirds, format));
    markEdited();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const missing = useMemo(
    () =>
      missingBracketPicks(
        buildBracketPrediction({
          state: bracketState,
          userName: '',
          predictionName: '',
          topScorer: '',
          groups: {},
          thirds: [],
          knockoutsOnly: true,
        }),
        format.thirdPlaceMatch,
      ),
    [bracketState, format.thirdPlaceMatch],
  );

  const generatePredictionData = async () => {
    if (!predictionName.trim()) {
      toast.error('Ponle nombre a tu porra.');
      return;
    }
    if (!isAuthenticated && (!userName || !bracketState.champion)) {
      toast.error('Pon tu nombre y completa el cuadro hasta el campeón.');
      return;
    }
    if (activeGroupPichichi && !topScorer) {
      toast.error('Falta el pichichi.');
      return;
    }
    if (isKnockoutsOnly && hasIncompleteR32(bracketState)) {
      toast.error('Rellena todos los equipos de la primera ronda.');
      return;
    }
    const repeated = isKnockoutsOnly && repeatedInFirstRound(bracketState);
    if (repeated) {
      toast.error(`${repeated} está dos veces en la primera ronda.`);
      return;
    }
    const predictionData = buildBracketPrediction({
      state: bracketState,
      userName,
      predictionName,
      topScorer,
      groups: readGroupsDraft(activeGroupId, userId),
      thirds: readThirdsDraft(activeGroupId, userId) ?? [],
      knockoutsOnly: isKnockoutsOnly,
      thirdPlaceMatch: format.thirdPlaceMatch,
    });
    if (activeGroupIsLocked) {
      toast.error('El plazo para enviar o modificar porras en esta liga ha finalizado.');
      return;
    }
    if (saving) return;
    setSaving(true);
    dismissUndoToasts();
    /** Envía la porra; si entre tanto se guardó otra, pregunta cuál vale. */
    const send = async (dirty = false): Promise<boolean> => {
      const knownSaves = savesRef.current;
      const chosenAt = nextSaveAt(knownSaves);
      savesRef.current = chosenAt === undefined ? knownSaves : [...knownSaves, chosenAt];
      const { isTouched, onSaved } = bracketSending(activeGroupId, userId, savesRef.current);
      try {
        const saved = await createPrediction(
          { ...predictionData, chosenAt, knownSaves },
          activeGroupId,
        );
        const { touched, saves } = onSaved(saved?.chosenAt ?? chosenAt, dirty);
        // Lo tocado mientras se guardaba no va en lo guardado: sigue siendo de aquí.
        if (shownScopeRef.current === draftScope) {
          savesRef.current = saves;
          setHasUnsavedChanges(touched);
        }
        return true;
      } catch (e) {
        if (!isApiError(e, 409)) throw e;
        const touched = dirty || isTouched();
        const chosen = await hydration.resolveConflict(activeGroupId);
        if (!chosen) throw e;
        if (chosen === 'local') return send(touched);
        setHasUnsavedChanges(chosen === 'unanswered');
        if (chosen === 'unanswered') toast.error('Porra sin guardar.');
        return chosen === 'same';
      }
    };
    try {
      if (await send()) toast.success(missing ? `Porra guardada. ${missing}.` : 'Porra guardada.');
      fetchData();
    } catch (e) {
      toast.error(errorMessage(e, 'No se pudo guardar la porra. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  // Primera ronda sin nada elegido, con y sin los clasificados que ya son seguros.
  const emptyFirstRound = getDefaultBracketState(bracketState.topologyVersion, format);
  const officialFirstRound = isKnockoutsOnly
    ? (fillKnownQualifiers(emptyFirstRound, officialPoints, groupOdds, thirds) ?? emptyFirstRound)
    : emptyFirstRound;
  /** Hueco de la primera ronda: su texto y el equipo que ya es seguro que va en él. */
  const firstRoundSlot = (side: Side, matchIndex: number, isHome: boolean) => {
    const slot = isHome ? 'home' : 'away';
    const nameIn = (state: BracketState) => firstRoundOf(state)[side][matchIndex]?.[slot]?.name;
    return { label: nameIn(emptyFirstRound) ?? '', official: nameIn(officialFirstRound) };
  };

  /** Equipos puestos en un cruce de la primera ronda que ya se sabe que no juegan. */
  const officialSlots = firstRoundMatches(officialFirstRound).flatMap((m) => [m.home, m.away]);
  const misplaced = isKnockoutsOnly
    ? firstRoundMatches(bracketState)
        .flatMap((m) => [m.home, m.away])
        .flatMap((team, index) => {
          const official = officialSlots[index]?.name ?? 'º';
          const name = team?.name ?? 'º';
          if (name.includes('º') || name === official) return [];
          // El hueco ya tiene a otro, o el equipo ya tiene otro hueco.
          const known =
            !official.includes('º') || officialSlots.some((slot) => slot?.name === name);
          return known ? [name] : [];
        })
    : [];

  const getTeamStatus = (team: string | null | undefined) =>
    officialGroupStatus(team, officialPoints, groupOdds);

  const hasPlaceholders = useMemo(() => hasPlaceholderSlots(bracketState), [bracketState]);

  const isInitialState =
    !isKnockoutsOnly && hasPlaceholders && groupOdds && Object.keys(groupOdds).length > 0;

  const handleResetToGroupStage = () => {
    // Antes de vaciar el cuadro se guardan los grupos que se deducen de él.
    if (!hasValidGroupSelections(savedGroupsDraft)) storeGroupsFromBracket();
    const kinds = ['groups', 'advancing', 'bracketedited', 'bracketextra'] as const;
    const previous = kinds.map(
      (kind) => [kind, readJsonDraft(kind, activeGroupId, userId)] as const,
    );
    const previousBracket = bracketState;
    const previousSaves = savesRef.current;
    const hadUnsavedChanges = hasUnsavedChanges;
    setBracketState(getDefaultBracketState(bracketState.topologyVersion, format));
    removeDraft('bracket', activeGroupId, userId);
    setHasUnsavedChanges(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // Vaciar el cuadro sin avisar era un riesgo: durante unos segundos se puede recuperar.
    undoToast(
      'Cuadro vaciado: vuelves a la fase de grupos',
      () => {
        const now = useAppStore.getState();
        if (now.userId !== userId) return;
        writeDraft('bracket', activeGroupId, userId, previousBracket);
        for (const [kind, value] of previous) {
          if (value === undefined) removeDraft(kind, activeGroupId, userId);
          else writeDraft(kind, activeGroupId, userId, value);
        }
        // En otra liga, el cuadro recuperado espera en su borrador.
        if (now.activeGroupId !== activeGroupId) return;
        savesRef.current = previousSaves;
        setBracketState(previousBracket);
        setSavedGroupsDraft(readGroupsDraft(activeGroupId, userId));
        setSavedThirdsDraft(readThirdsDraft(activeGroupId, userId));
        setHasUnsavedChanges(hadUnsavedChanges);
      },
      { undoneMessage: 'Cuadro recuperado' },
    );
  };

  return {
    bracketState,
    setBracketState,
    format,
    /** El cuadro aún no es el del torneo de la liga (se está cargando su forma). */
    shapePending: loadingFormat || !hasShapeOf(bracketState, format),
    userName,
    setUserName,
    topScorer,
    setTopScorer: (value: string) => {
      setTopScorer(value);
      markEdited({ scorer: value });
    },
    predictionName,
    setPredictionName: (value: string) => {
      setPredictionName(value);
      markEdited({ name: value });
    },
    hydrationFailed: hydration.failed,
    hydrationPending: bracketPending,
    unsent: hydration.unsent,
    retryHydration: hydration.retry,
    hasUnsavedChanges,
    saving,
    /** Qué falta en un cuadro que ya se había guardado o completado; vacío mientras se rellena. */
    missing: savedPredictionId || latestSaved?.data || crowned ? missing : '',
    isKnockoutsOnly,
    allTeams,
    isInitialState,
    isAuthenticated,
    activeGroupId,
    userId,
    groupOdds,
    activeGroupPichichi,
    activeGroupIsLocked,
    activeGroupLockDate,
    setR32Team,
    firstRoundSlot,
    misplaced,
    advanceTeam,
    markEdited: () => markEdited(),
    handleGroupStageComplete,
    generatePredictionData,
    getTeamStatus,
    handleResetToGroupStage,
    savedGroupsDraft,
    savedThirdsDraft,
    savedPredictionId,
  };
}
