import toast from 'react-hot-toast';
import { useState, useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { useClosedOnTime } from './useClosedOnTime';
import { onlineManager, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useActiveLeague, useSession } from '../context/leagueData';
import {
  fetchMatchdayFixtures,
  fetchSurvivorStatus,
  submitMatchdayPredictions,
} from '../services/api';
import { isApiError } from '../services/apiError';
import { useOnline } from '../services/connection';
import { draftInFlight, markSent, ownDraft, trackDraft } from '../services/pendingDrafts';
import { leaderboardMatchdaysQuery } from '../services/queries';
import { queryKeys } from '../services/queryKeys';
import { serverNow } from '../services/serverClock';
import type {
  MatchdayFixture,
  MatchdayPredictionInput,
  MatchdaySubmissionResult,
} from '../types/api';
import { errorMessage } from '../utils/errors';
import { useSlow } from './useSlow';
import { undoToast } from '../utils/undoToast';
import { draftKey, readDraft } from '../utils/drafts';
import { savePace, type SavePace } from '../utils/savePace';
import {
  EMPTY_PREDICTION,
  survivorUsedTeams,
  filterFixtures,
  hasLiveMatch,
  hasPrediction,
  isPendingFixture,
  parseDraft,
  resolveRound,
  roundLabelFor,
  roundsFromFixtures,
  roundsFromMatchdays,
  sortFightCard,
  withSign,
  unsentCount,
  unsentIds,
  type Draft,
  type DraftPrediction,
  type MatchSign,
  type StatusFilter,
} from '../utils/matchday';
import {
  buildSubmission,
  discardedText,
  editDraft,
  MAX_PER_REQUEST,
  mergeDraftWithServer,
  type MergedDraft,
  withoutRejected,
  closedPick,
  onePickPerRound,
  OVERRIDDEN_TEXT,
  SURVIVOR_UNDO,
  sendableDraft,
  withoutSaved,
} from '../utils/unsentMatchday';
import { carriedRound, keptRound, stateIn, useKeepRound } from '../utils/keptRound';
import { wantsPending } from '../utils/toPending';
import { isNbaRegularSeason } from '../utils/nbaPlayoffs';
import { MATCH_KINDS } from '../context/leagueKind';
import { safeLocal } from '../services/safeStorage';

interface SaveVariables {
  groupId: string;
  items: MatchdayPredictionInput[];
  survivor: boolean;
}

/** Estado del guardado automático, para la cabecera de la jornada. */
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/** El servidor no admite lo enviado tal cual: repetirlo no sirve. */
const REJECTED = new Set([400, 404, 409]);

/** Envíos por minuto que salen al momento, sin esperar; a partir de ahí los toques se agrupan. */
const FREE_SAVES = 60;
/** El marcador se afina a toques: se envía al parar un instante, no gol a gol. */
const SCORE_PAUSE_MS = 300;
/** Agrupando, los toques seguidos se envían juntos: al parar esto… */
const SAVE_PAUSE_MS = 700;
/** …y, si no se para, cada tanto. Es también lo que se espera sin toques para volver a pedir la jornada y el ranking. */
const SAVE_EVERY_MS = 3_000;
/** Si el partido se cierra antes de esto, se envía ya. */
const CLOSING_MS = 10_000;
/** Con «demasiadas peticiones», lo que se espera para volver a probar. */
const LIMITED_MS = 20_000;

/** Cuántas jornadas se miran por delante al llegar desde «Predecir». */
const MAX_SEEK = 3;

/** Toques a la espera de enviarse juntos. */
interface Pause {
  timer: ReturnType<typeof setTimeout> | undefined;
  /** El primero que espera, o 0. */
  since: number;
  /** El último envío. */
  sentAt: number;
  /** El servidor ha contestado «demasiadas peticiones». */
  limited: boolean;
  pace: SavePace;
}

/**
 * Cuánto espera un toque: nada (o `settle`) mientras se envía poco; con muchos seguidos, a que se pare un
 * momento, sin enviar más de una vez cada {@link SAVE_EVERY_MS}.
 */
function nextWait(pause: Pause, settle: number): number {
  const now = Date.now();
  pause.since ||= now;
  if (pause.limited) return pause.sentAt + LIMITED_MS - now;
  if (pause.pace.calm()) return Math.min(settle, pause.since + SAVE_EVERY_MS - now);
  return Math.min(
    Math.max(SAVE_PAUSE_MS, pause.sentAt + SAVE_EVERY_MS - now),
    pause.since + SAVE_EVERY_MS - now,
  );
}

const NOTHING_LOST = { count: 0, removed: 0 };
const EMPTY_FIXTURES: MatchdayFixture[] = [];

/** Lo que pidió la portada hace más de esto no se enseña ni un momento. */
const HOME_FIXTURES_MAX_AGE = 5 * 60_000;

/** Jornada que pide el enlace que trae a la pantalla: `navigate('/jornadas', { state: { round } })`. */
const requestedRoundIn = (state: unknown): string | null =>
  state && typeof state === 'object' && 'round' in state && typeof state.round === 'string'
    ? state.round
    : null;

/**
 * Estado, consultas y acciones de la pantalla de jornadas de una liga.
 *
 * Las jornadas salen del resumen por jornada de la liga y solo se piden los partidos de la
 * jornada elegida. Si el resumen falla o viene vacío, se pide la temporada entera y las
 * jornadas se sacan de los partidos.
 */
export function useMatchdayPredictor() {
  const { activeGroupId, userId, userName, isAuthenticated } = useSession();
  const { activeGroupIsLocked, activeGroupPoolFormat, activeCompetitionExternalId, leagueKind } =
    useActiveLeague();
  // NFL y NBA se juegan por semanas («Semana 9»), no por jornadas.
  const weeks =
    activeCompetitionExternalId === 'nfl' || isNbaRegularSeason(activeCompetitionExternalId);

  const isMatchDay = MATCH_KINDS[leagueKind];

  const isSurvivor = activeGroupPoolFormat === 'SURVIVOR';

  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  // Se abre en la jornada que pide quien enlaza (la portada, con un adelantado de la 23 que se juega en
  // la 15, abre la 23); si no, en la actual.
  const [cameWith] = useState(() => stateIn(location.state, activeGroupId));
  const [kept] = useState(
    () => keptRound(activeGroupId) ?? carriedRound(location.state, activeGroupId),
  );
  /** La jornada pedida o elegida, no la que sale sola: es la que se recuerda. */
  const [chosenRound, setChosenRound] = useState(() => kept ?? requestedRoundIn(cameWith));
  useKeepRound(activeGroupId, chosenRound);
  const [selectedRound, setSelectedRound] = useState(chosenRound);
  // Al entrar desde el menú (sin jornada ni persona que mirar) también se busca, pero solo si en la actual no hay nada que ver tuyo.
  const [toPending] = useState(() => wantsPending(cameWith));
  const [seeking, setSeeking] = useState(() => !kept && (toPending || cameWith == null));
  /** Elegir una jornada a mano para la búsqueda. */
  const chooseRound = (round: string | null) => {
    setSeeking(false);
    setSelectedRound(round);
    setChosenRound(round);
  };
  const [statusFilter, setStatusFilterState] = useState<StatusFilter>('UPCOMING');
  // Jornada en la que se pulsó «Por jugar» a mano: ahí se respeta aunque esté vacía.
  const [upcomingPickedRound, setUpcomingPickedRound] = useState<string | null>(null);
  // Lo elegido desde que se abrió «Por completar»: se queda a la vista hasta cambiar de pestaña o de
  // jornada. Si se fuera al primer toque, no se podría afinar el marcador y el siguiente «+» caería en
  // otro partido.
  const [touched, setTouched] = useState<{ round: string | null; ids: Set<number> }>({
    round: null,
    ids: new Set(),
  });
  const [selectedMatchForFriends, setSelectedMatchForFriends] = useState<MatchdayFixture | null>(
    null,
  );
  const [localPredictions, setLocalPredictions] = useState<Draft>({});
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');
  // Predicciones del borrador, de cualquier jornada, que el servidor aún no ha confirmado.
  const [unsent, setUnsent] = useState<string[]>([]);
  // Predicciones que no llegaron a tiempo: su partido se cerró antes de guardarse.
  const [discarded, setDiscarded] = useState(NOTHING_LOST);
  // Un solo guardado a la vez: lo que se elija mientras tanto sale en cuanto termine.
  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);
  const mountedRef = useRef(true);
  /**
   * Las acciones del último pintado. Lo que continúa después de una espera (una respuesta, un temporizador,
   * «Deshacer») pasa siempre por aquí: entre tanto se ha podido cambiar de jornada, y las suyas pintarían la anterior.
   */
  const latest = useRef({ reloadSaved, sendNow, saveDraft, waitForQuota, resend });
  const online = useOnline();
  // El borrador es de cada usuario: en un dispositivo compartido no se ve el de otro.
  const draftUser = userId || userName;
  const storageKey = draftKey('matchday', activeGroupId, draftUser);

  const [pace] = useState(() => savePace(FREE_SAVES));
  const pause = useRef<Pause>({ timer: undefined, since: 0, sentAt: 0, limited: false, pace });
  const [paused, setPaused] = useState(false);
  /** Envíos confirmados: mientras avancen, tocar seguido no es que tarde. */
  const [confirmed, setConfirmed] = useState(0);
  /** Lo guardado cambia la jornada, el ranking y los resúmenes, que aún no se han vuelto a pedir. */
  const reload = useRef({
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    due: false,
  });

  useEffect(() => {
    mountedRef.current = true;
    const [saving, reloading] = [pause.current, reload.current];
    return () => {
      mountedRef.current = false;
      // Lo que estaba a la espera lo envía ahora `pendingDrafts`, al soltar el borrador.
      clearTimeout(saving.timer);
      saving.timer = undefined;
      if (reloading.due) latest.current.reloadSaved();
    };
  }, []);

  // Con la pantalla abierta el borrador lo envía ella; al salir, lo que quede sale de `pendingDrafts`.
  useEffect(
    () => (isAuthenticated ? ownDraft(storageKey) : undefined),
    [storageKey, isAuthenticated],
  );

  /** El borrador de la liga, de todas sus jornadas. Se lee siempre de su sitio: es la única copia. */
  const readStored = (): Draft => {
    try {
      return parseDraft(readDraft('matchday', activeGroupId, draftUser)) ?? {};
    } catch (e) {
      console.warn('Error reading matchday draft', e);
      return {};
    }
  };

  const persistDraft = (draft: Draft) => {
    if (Object.keys(draft).length) safeLocal.setItem(storageKey, JSON.stringify(draft));
    else safeLocal.removeItem(storageKey);
    setUnsent(unsentIds(draft));
  };

  /** La cola sigue aunque se cambie de pantalla: entonces lo perdido se dice con un aviso flotante. */
  const reportDiscarded = ({ discarded: count, removed = 0 }: MergedDraft) => {
    if (count === 0) return;
    // En superviviente ya ha vuelto la elección anterior: no queda nada que deshacer.
    toast.dismiss(SURVIVOR_UNDO);
    if (mountedRef.current)
      setDiscarded((previous) => ({
        count: previous.count + count,
        removed: previous.removed + removed,
      }));
    else toast.error(discardedText(count, removed));
  };
  const reportRejected = ({ rejected }: MergedDraft) => {
    if (!rejected) return;
    toast.dismiss(SURVIVOR_UNDO);
    rejected.forEach((text) => toast.error(text));
  };
  const reportOverridden = (count: number) => {
    if (count > 0) toast(OVERRIDDEN_TEXT, { id: 'overridden' });
  };

  // Sin liga seleccionada, a Mis ligas. Las demás clases de liga no llegan aquí (MatchdayPredictor).
  useEffect(() => {
    if (!activeGroupId && isAuthenticated) navigate('/mis-ligas');
  }, [activeGroupId, isAuthenticated, navigate]);

  const enabled = Boolean(activeGroupId && isMatchDay);

  // Jornadas de la liga; es la misma consulta que usa el ranking, así que suele estar en caché.
  const matchdaysQuery = useQuery({ ...leaderboardMatchdaysQuery(activeGroupId), enabled });
  const summaryRounds = useMemo(
    () => (matchdaysQuery.data?.length ? roundsFromMatchdays(matchdaysQuery.data) : null),
    [matchdaysQuery.data],
  );
  const wholeSeason =
    matchdaysQuery.isLoadingError || (matchdaysQuery.isSuccess && !matchdaysQuery.data.length);
  const requestedRound = summaryRounds ? resolveRound(selectedRound, summaryRounds) : null;

  // La portada ya pidió la jornada en curso: se enseña mientras llega la respuesta de esta pantalla.
  // Se mira una vez, al abrir: si algo la invalida después, no desaparece lo que ya se está viendo.
  const [fromHome, setFromHome] = useState(() => {
    const state = queryClient.getQueryState<MatchdayFixture[]>(
      queryKeys.leagueCurrentRound(activeGroupId),
    );
    // Tras guardar una predicción o cambiar un resultado, lo de la portada ya no vale.
    if (!state?.data || state.isInvalidated) return null;
    if (Date.now() - state.dataUpdatedAt > HOME_FIXTURES_MAX_AGE) return null;
    return { groupId: activeGroupId, fixtures: state.data };
  });
  const homeFixtures = useMemo(() => {
    const current = matchdaysQuery.data?.find((matchday) => matchday.current)?.label;
    if (fromHome?.groupId !== activeGroupId || !requestedRound || requestedRound !== current)
      return undefined;
    // Trae también partidos de otras jornadas que se juegan estos días.
    const own = fromHome.fixtures.filter(
      (f) => !f.otherRound && roundLabelFor(f) === requestedRound,
    );
    return own.length > 0 ? own : undefined;
  }, [fromHome, activeGroupId, matchdaysQuery.data, requestedRound]);

  const fixturesKey = queryKeys.matchdayFixtures(activeGroupId, draftUser, requestedRound ?? '');
  const fixturesQuery = useQuery({
    queryKey: fixturesKey,
    queryFn: () => fetchMatchdayFixtures(activeGroupId, requestedRound ?? ''),
    placeholderData: homeFixtures,
    enabled: enabled && (requestedRound !== null || wholeSeason),
    // El WebSocket ya invalida al cambiar un resultado; el sondeo solo cubre los partidos en
    // juego (reloj y marcador en directo) por si se pierde un mensaje.
    refetchInterval: (query) => (hasLiveMatch(query.state.data) ? 30_000 : false),
  });
  const serverFixtures = fixturesQuery.data ?? EMPTY_FIXTURES;
  const provisional = fixturesQuery.isPlaceholderData;
  // Con la primera respuesta de verdad, la copia de la portada ya no vuelve a salir.
  if (fromHome && fixturesQuery.isSuccess && !provisional) setFromHome(null);
  const refreshFixtures = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.matchdayFixtures(activeGroupId) });
  const fixtures = useClosedOnTime(serverFixtures, () => void refreshFixtures());

  // Superviviente: si sigue vivo y qué equipos ya ha gastado en otras jornadas.
  const survivorKey = queryKeys.survivorStatus(activeGroupId, draftUser);
  const survivorQuery = useQuery({
    queryKey: survivorKey,
    queryFn: () => fetchSurvivorStatus(activeGroupId),
    enabled: enabled && isSurvivor && isAuthenticated,
  });

  /** Últimos partidos del servidor ya mezclados con el borrador: antes no se sabe qué falta por predecir. */
  const [synced, setSynced] = useState<MatchdayFixture[] | null>(null);
  /** El borrador local manda en los partidos abiertos y el servidor en los cerrados. */
  const syncDraft = (repaint = true) => {
    // Con la jornada aún sin llegar no hay nada que mezclar: se hace al recibirla.
    if (serverFixtures.length === 0) return;
    const all = mergeDraftWithServer(serverFixtures, readStored(), {
      saving: inFlightRef.current,
      leagueLocked: activeGroupIsLocked,
    });
    const single = isSurvivor ? onePickPerRound(serverFixtures, all) : all;
    const merged =
      isSurvivor && !inFlightRef.current ? withoutRejected(serverFixtures, single) : single;
    if (repaint) setLocalPredictions(merged.predictions);
    // Con lo de la portada solo se pinta: qué se guardó y qué no lo dice la respuesta de verdad.
    if (provisional) return;
    setSynced(serverFixtures);
    persistDraft(merged.draft);
    reportDiscarded(merged);
    reportRejected(merged);
    reportOverridden(merged.overridden);
    // Se perdió la respuesta, pero el servidor ya lo tiene: el aviso de error sobra.
    if (unsentCount(merged.draft) === 0) {
      setSaveErrorMsg('');
      setSaveStatus((status) => (status === 'error' ? 'idle' : status));
    }
  };
  const syncOnData = useEffectEvent(() => syncDraft());
  useEffect(() => {
    syncOnData();
  }, [serverFixtures, provisional, storageKey, activeGroupIsLocked]);

  const roundList = useMemo(
    () => summaryRounds ?? roundsFromFixtures(fixtures),
    [summaryRounds, fixtures],
  );
  const availableRounds = roundList.rounds;
  const activeRound = resolveRound(selectedRound, roundList);
  const roundIndex = selectedRound ? availableRounds.indexOf(selectedRound) : -1;

  // La primera vez (o si la jornada elegida ya no existe) se queda fija la jornada actual.
  useEffect(() => {
    if (activeRound && activeRound !== selectedRound) setSelectedRound(activeRound);
  }, [activeRound, selectedRound]);

  /** El error se ve en lugar del aviso de deshacer. */
  const showSaveError = (error: unknown) => {
    toast.dismiss(SURVIVOR_UNDO);
    setSaveErrorMsg(errorMessage(error, 'No se pudo guardar la predicción'));
    setSaveStatus('error');
  };

  const saveMutation = useMutation<MatchdaySubmissionResult, Error, SaveVariables>({
    mutationFn: ({ groupId, items }) =>
      trackDraft(storageKey, submitMatchdayPredictions(groupId, items)),
    onSuccess: async (_data, { groupId, items, survivor }) => {
      const rest = withoutSaved(readStored(), items);
      // Superviviente: los huecos que dejó cambiar de partido ya están en el servidor.
      persistDraft(survivor && unsentCount(rest) === 0 ? {} : rest);
      pause.current.limited = false;
      setConfirmed((count) => count + 1);
      setSaveErrorMsg('');
      setSaveStatus(unsentCount(rest) === 0 ? 'saved' : 'idle');
      // Más de las que caben en un envío: el resto sale al acabar este.
      if (items.length === MAX_PER_REQUEST && unsentCount(rest) > 0) queuedRef.current = true;
      reload.current.due = true;
      const cut = await markSent(queryClient, groupId, items, survivor);
      // En superviviente, qué elección ha sustituido lo dice el servidor.
      if (cut || survivor) void refreshFixtures();
    },
    onError: async (err) => {
      if (isApiError(err) && REJECTED.has(err.status) && (await dropClosed())) {
        // Sin los que ya no admiten predicción, el resto se puede enviar.
        queuedRef.current = true;
        return;
      }
      if (waitForQuota(err)) return;
      showSaveError(err);
      // Sin respuesta no se sabe si llegó a guardarse: lo dirán los partidos.
      if (isApiError(err, 0)) void refreshFixtures();
    },
    onSettled: () => {
      inFlightRef.current = false;
      if (queuedRef.current) {
        queuedRef.current = false;
        latest.current.saveDraft();
      } else scheduleReload();
    },
  });

  /** Vuelve a pedir lo que cambia al guardar. */
  function reloadSaved() {
    clearTimeout(reload.current.timer);
    reload.current.due = false;
    void refreshFixtures();
    queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(activeGroupId) });
    // Lo que falta, en Inicio y en Mis ligas.
    queryClient.invalidateQueries({ queryKey: queryKeys.myLeagueSummaries() });
  }

  /** Una sola vez, cuando se deja de tocar; fuera de la pantalla, ya. */
  function scheduleReload() {
    if (!reload.current.due) return;
    clearTimeout(reload.current.timer);
    if (mountedRef.current)
      reload.current.timer = setTimeout(() => latest.current.reloadSaved(), SAVE_EVERY_MS);
    else reloadSaved();
  }

  /** Lo que falta para enviar sin que se cierre antes ninguno de los partidos pendientes. */
  function untilClosing(): number {
    const now = serverNow() ?? Date.now();
    const waiting = new Set(unsentIds(readStored()));
    const closings = fixtures
      .filter((f) => !f.locked && f.lockAt && waiting.has(String(f.matchId)))
      .map((f) => Date.parse(f.lockAt as string) - now - CLOSING_MS);
    return Math.min(...closings);
  }

  function sendAfter(ms: number) {
    clearTimeout(pause.current.timer);
    pause.current.timer = setTimeout(() => latest.current.sendNow(), ms);
    // Esperando a que pase el límite ya no es una pausa: sale «Sin enviar».
    setPaused(ms <= SAVE_EVERY_MS);
  }

  /** Envía ya lo que esperaba a que se dejara de tocar. */
  function sendNow() {
    clearTimeout(pause.current.timer);
    pause.current.timer = undefined;
    pause.current.since = 0;
    setPaused(false);
    // Tras una espera larga se mira antes qué ha cambiado en otro dispositivo.
    if (pause.current.limited) void resume();
    else saveDraft();
  }

  /** Guarda lo que se acaba de tocar; con muchos toques seguidos, junto con los que le sigan. */
  function queueSave(settle = 0) {
    clearTimeout(reload.current.timer);
    const ms = Math.min(nextWait(pause.current, settle), untilClosing());
    if (ms <= 0 || !onlineManager.isOnline()) {
      latest.current.sendNow();
      return;
    }
    setSaveStatus((status) => (status === 'saved' ? 'idle' : status));
    sendAfter(ms);
  }

  /** «Demasiadas peticiones»: no hay nada que corregir ni que pulsar, se vuelve a probar solo. */
  function waitForQuota(error: unknown): boolean {
    if (!isApiError(error, 429)) return false;
    pause.current.limited = true;
    pause.current.sentAt = Date.now();
    setSaveErrorMsg('');
    setSaveStatus('idle');
    if (mountedRef.current)
      sendAfter(Math.max(SAVE_EVERY_MS + 1, Math.min(LIMITED_MS, untilClosing())));
    return true;
  }

  /**
   * El servidor rechaza el envío entero por un solo partido cerrado (o que ya no está en la liga), y
   * puede ser de otra jornada. Se piden todos y se quitan del borrador los que ya no valen. Dice si ha
   * quitado alguno.
   */
  async function dropClosed(): Promise<boolean> {
    try {
      const [season, status] = await Promise.all([
        fetchMatchdayFixtures(activeGroupId, ''),
        isSurvivor ? fetchSurvivorStatus(activeGroupId) : null,
      ]);
      if (status) queryClient.setQueryData(survivorKey, status);
      return checkDraft(season, status?.eliminated);
    } catch {
      return false;
    }
  }

  /** Quita del borrador lo que ya no se puede enviar, con la temporada recién pedida. Dice si ha quitado algo. */
  function checkDraft(season: MatchdayFixture[], eliminated = false): boolean {
    if (season.length === 0) return false;
    const draft = readStored();
    const merged = sendableDraft(season, draft, { survivor: isSurvivor, eliminated });
    // Igual, también en lo que se envía: vaciar un hueco no cambia cuántos hay.
    if (JSON.stringify(merged.draft) === JSON.stringify(draft)) return false;
    persistDraft(merged.draft);
    setLocalPredictions((previous) => ({ ...previous, ...merged.predictions }));
    reportDiscarded(merged);
    reportRejected(merged);
    reportOverridden(merged.overridden);
    void refreshFixtures();
    return true;
  }

  /**
   * Envía lo que quedó pendiente de antes (un corte, la app cerrada). Los partidos de la pantalla pueden ser
   * viejos: se piden todos y no se envía lo que mientras tanto se cambió desde otro dispositivo.
   */
  async function resume() {
    if (activeGroupIsLocked || !isAuthenticated || unsentCount(readStored()) === 0) return;
    if (inFlightRef.current || !onlineManager.isOnline() || draftInFlight(storageKey)) {
      saveDraft();
      return;
    }
    inFlightRef.current = true;
    setSaveStatus('saving');
    let failure: unknown = null;
    try {
      const season = await fetchMatchdayFixtures(activeGroupId, '');
      // Al salir de la pantalla lo envía `pendingDrafts`.
      if (mountedRef.current) checkDraft(season);
    } catch (error) {
      failure = error;
    }
    inFlightRef.current = false;
    queuedRef.current = false;
    if (!mountedRef.current) return;
    if (!failure) latest.current.saveDraft();
    else if (!latest.current.waitForQuota(failure)) showSaveError(failure);
  }

  /** Al acabar otro envío: lo que quede, o lo que haya dejado en el servidor. */
  function resend() {
    if (unsentCount(readStored()) > 0) void resume();
    else saveDraft();
  }

  const slow = useSlow(unsent.length > 0 && !paused, confirmed);

  // «Guardado» se queda 3 s y vuelve a desaparecer.
  useEffect(() => {
    if (saveStatus !== 'saved') return;
    const timer = setTimeout(() => setSaveStatus('idle'), 3000);
    return () => clearTimeout(timer);
  }, [saveStatus]);

  const updatePrediction = (matchId: number, prediction: DraftPrediction) => {
    keepShown(matchId);
    persistDraft(editDraft(readStored(), fixtures, { [matchId]: prediction }));
    setLocalPredictions((previous) => ({ ...previous, [matchId]: prediction }));
  };

  const keepShown = (matchId: number) =>
    setTouched((previous) => ({
      round: activeRound,
      ids: new Set([...(previous.round === activeRound ? previous.ids : []), matchId]),
    }));

  const predictionFor = (matchId: number) => localPredictions[matchId] || EMPTY_PREDICTION;

  const roundFixtures = useMemo(
    () =>
      sortFightCard(
        activeRound ? fixtures.filter((f) => roundLabelFor(f) === activeRound) : fixtures,
      ),
    [fixtures, activeRound],
  );

  /** Envía el borrador de la liga, de todas sus jornadas; si ya hay un guardado en curso, sale justo después. */
  function saveDraft() {
    if (activeGroupIsLocked || !isAuthenticated) return;
    if (inFlightRef.current) {
      queuedRef.current = true;
      return;
    }
    // Sin red se queda «Sin enviar»: sale solo al volver.
    if (!onlineManager.isOnline()) {
      setSaveErrorMsg('');
      setSaveStatus('idle');
      return;
    }
    // Al abrir la app ya se estaba enviando: al acabar se mira qué queda.
    const flight = draftInFlight(storageKey);
    if (flight) {
      const next = () => {
        if (mountedRef.current) latest.current.resend();
        // «Deshacer» desde otra pantalla, con el cambio aún enviándose.
        else if (unsentCount(readStored()) > 0) latest.current.sendNow();
      };
      flight.then(next, next);
      return;
    }
    const items = buildSubmission(fixtures, readStored()).slice(0, MAX_PER_REQUEST);
    if (items.length === 0) {
      setSaveErrorMsg('');
      setSaveStatus((status) => (status === 'saved' ? status : 'idle'));
      // Con una respuesta en camino, repintar con la anterior quitaría lo que se acaba de guardar.
      syncDraft(queryClient.isFetching({ queryKey: fixturesKey, exact: true }) === 0);
      scheduleReload();
      return;
    }
    inFlightRef.current = true;
    pause.current.sentAt = Date.now();
    pace.sent();
    setSaveStatus('saving');
    saveMutation.mutate({ groupId: activeGroupId, items, survivor: isSurvivor });
  }

  // Lo que quedó sin guardar (sin conexión, o se cerró la app a medias) se envía al llegar los
  // partidos y al volver la red. Va después del efecto que mezcla el borrador, así que ya lo tiene al día.
  const resumeSave = useEffectEvent(() => {
    // Con toques a la espera, lo pendiente ya sale con ellos.
    if (pause.current.timer === undefined) void resume();
  });
  useEffect(() => {
    latest.current = { reloadSaved, sendNow, saveDraft, waitForQuota, resend };
  });
  useEffect(() => {
    if (online && !provisional && serverFixtures.length > 0) resumeSave();
  }, [serverFixtures, provisional, online]);

  // Al ocultar o cerrar la app no se espera a que se deje de tocar.
  useEffect(() => {
    const onHidden = () => {
      if (document.hidden && pause.current.timer !== undefined) latest.current.sendNow();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, []);

  /** Tenis (ganador y sets) o marcador de fútbol: se guarda al momento, como un signo. */
  const handleScorePick = (matchId: number, prediction: DraftPrediction) => {
    if (!isAuthenticated) {
      toast.error('Inicia sesión para guardar tus predicciones.');
      return;
    }
    updatePrediction(matchId, prediction);
    queueSave(SCORE_PAUSE_MS);
  };

  /** Elegir un signo lo guarda: no hay botón de guardar. */
  const handleQuickSign = (matchId: number, sign: MatchSign) => {
    if (!isAuthenticated) {
      toast.error('Inicia sesión para guardar tus predicciones.');
      return;
    }
    updatePrediction(matchId, withSign(sign));
    queueSave();
  };

  /** Pelea de la UFC: ganador, método y asalto se guardan al momento, como un signo. */
  const handleFightPick = (matchId: number, pick: DraftPrediction) => {
    if (!isAuthenticated) {
      toast.error('Inicia sesión para guardar tus predicciones.');
      return;
    }
    updatePrediction(matchId, pick);
    queueSave();
  };

  /**
   * Superviviente: elegir un equipo deja vacíos los demás partidos abiertos de la jornada, porque
   * solo vale una elección; el servidor sustituye la anterior al guardar.
   */
  const handleSurvivorPick = (matchId: number, sign: '1' | '2') => {
    if (!isAuthenticated) {
      toast.error('Inicia sesión para guardar tu elección.');
      return;
    }
    // El borrador puede traer lo elegido en otra pestaña, que aquí aún no se ve.
    const stored = readStored();
    const current = (id: number) => stored[id] ?? localPredictions[id] ?? EMPTY_PREDICTION;
    const cleared: Draft = {};
    // Lo que había antes, para poder devolverlo desde el aviso de deshacer (T13).
    const before: Draft = {};
    roundFixtures
      .filter(
        (f) =>
          f.matchId !== matchId &&
          !f.locked &&
          (hasPrediction(stored[f.matchId]) || hasPrediction(localPredictions[f.matchId])),
      )
      .forEach((f) => {
        cleared[f.matchId] = EMPTY_PREDICTION;
        before[f.matchId] = current(f.matchId);
      });
    const picked = withSign(sign);
    keepShown(matchId);
    persistDraft(editDraft(stored, fixtures, { ...cleared, [matchId]: picked }));
    setLocalPredictions((previous) => ({ ...previous, ...cleared, [matchId]: picked }));
    queueSave();
    if (Object.keys(before).length === 0) return;
    const previousPick = current(matchId);
    undoToast(
      `Solo vale una elección por ${weeks ? 'semana' : 'jornada'}: se ha quitado la anterior.`,
      () => {
        const restored: Draft = { ...before, [matchId]: previousPick };
        // Los partidos de ahora: entre tanto se ha podido guardar el cambio.
        const now = queryClient.getQueryData<MatchdayFixture[]>(fixturesKey) ?? fixtures;
        persistDraft(editDraft(readStored(), now, restored));
        setLocalPredictions((previous) => ({ ...previous, ...restored }));
        queueSave();
      },
      { id: SURVIVOR_UNDO, undoneMessage: 'Vuelve tu elección anterior' },
    );
  };

  // Superviviente sin red: lo elegido en otra jornada solo está en el borrador, y de qué equipo es, en los
  // partidos de esa jornada que ya se pidieron.
  const usedTeams = useMemo(() => {
    const seen =
      isSurvivor && unsent.length > 0
        ? queryClient
            .getQueriesData<MatchdayFixture[]>({
              queryKey: queryKeys.matchdayFixtures(activeGroupId, draftUser),
            })
            .flatMap(([, round]) => round ?? [])
        : [];
    return survivorUsedTeams(
      survivorQuery.data,
      activeRound,
      seen,
      seen.length ? readStored() : {},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `readStored` lee el borrador, que cambia con `unsent`.
  }, [survivorQuery.data, activeRound, fixtures, unsent, isSurvivor, activeGroupId, draftUser]);

  /** Superviviente: la elección de la jornada ya está cerrada (o su partido, cancelado) y no se admite otra. */
  const survivorPickClosed =
    isSurvivor && activeRound !== null && Boolean(closedPick(fixtures, activeRound));

  // Superviviente: con un equipo elegido, o ya eliminado, la jornada no tiene nada pendiente.
  const survivorPicked =
    isSurvivor &&
    (Boolean(survivorQuery.data?.eliminated) ||
      roundFixtures.some((f) => hasPrediction(localPredictions[f.matchId])));

  const counts = useMemo(
    () => ({
      predicted: roundFixtures.filter((f) => hasPrediction(localPredictions[f.matchId])).length,
      pending: survivorPicked
        ? 0
        : roundFixtures.filter((f) => isPendingFixture(f, localPredictions, activeGroupIsLocked))
            .length,
      finished: roundFixtures.filter((f) => f.finished).length,
      upcoming: roundFixtures.filter((f) => !f.finished).length,
      total: roundFixtures.length,
    }),
    [roundFixtures, localPredictions, activeGroupIsLocked, survivorPicked],
  );

  // La jornada está entera y guardada, con algún partido aún abierto: se puede llevar a otra liga.
  const canCopy =
    isAuthenticated &&
    !isSurvivor &&
    !provisional &&
    counts.pending === 0 &&
    unsent.length === 0 &&
    roundFixtures.some((f) => !f.locked && hasPrediction(localPredictions[f.matchId]));

  const settled = synced === serverFixtures && !survivorQuery.isLoading;

  // Quien llega a predecir y en la jornada actual ya no puede (su partido empezó y sigue sin resultado)
  // pasa a la siguiente con algo pendiente. Quien solo entra, igual, salvo que ya predijera algo en la
  // actual: se queda en ella; y le vale la siguiente abierta aunque ya la tenga hecha. Si no la hay cerca,
  // se queda en la actual.
  const seekFrom = useRef<string | null>(null);
  const seek = useEffectEvent(() => {
    if (!settled || !activeRound || selectedRound !== activeRound) return;
    seekFrom.current ??= activeRound;
    const hops = roundIndex - availableRounds.indexOf(seekFrom.current);
    const next = availableRounds[roundIndex + 1];
    const stays = toPending
      ? survivorPicked
      : !isAuthenticated ||
        activeGroupIsLocked ||
        Boolean(survivorQuery.data?.eliminated) ||
        counts.predicted > 0 ||
        roundFixtures.some((f) => !f.locked);
    if (counts.pending > 0 || stays) setSeeking(false);
    else if (next && hops < MAX_SEEK) setSelectedRound(next);
    else {
      setSeeking(false);
      setSelectedRound(seekFrom.current);
    }
  });
  useEffect(() => {
    if (seeking) seek();
  }, [seeking, settled, activeRound, selectedRound]);

  // En una jornada ya jugada, «Por jugar» estaría vacío: se abre en los finalizados. Si se pulsa esa
  // pestaña a mano, se enseña lo que cuenta: ninguno.
  const activeFilter: StatusFilter =
    statusFilter === 'UPCOMING' &&
    counts.upcoming === 0 &&
    counts.finished > 0 &&
    upcomingPickedRound !== activeRound
      ? 'FINISHED'
      : statusFilter;

  const setStatusFilter = (filter: StatusFilter) => {
    setStatusFilterState(filter);
    setTouched({ round: activeRound, ids: new Set() });
    setUpcomingPickedRound(filter === 'UPCOMING' ? activeRound : null);
  };

  const displayedFixtures = useMemo(() => {
    if (activeFilter !== 'PENDING')
      return filterFixtures(roundFixtures, activeFilter, localPredictions, activeGroupIsLocked);
    const kept = touched.round === activeRound ? touched.ids : new Set<number>();
    if (survivorPicked && kept.size === 0) return [];
    return roundFixtures.filter(
      (f) => kept.has(f.matchId) || isPendingFixture(f, localPredictions, activeGroupIsLocked),
    );
  }, [
    roundFixtures,
    activeFilter,
    localPredictions,
    activeGroupIsLocked,
    survivorPicked,
    touched,
    activeRound,
  ]);

  return {
    isMatchDay,
    isSurvivor,
    survivor: survivorQuery.data ?? null,
    survivorLoading: survivorQuery.isLoading,
    usedTeams,
    survivorPickClosed,
    handleSurvivorPick,
    fixtures,
    activeRound,
    roundFixtures,
    isLoading: matchdaysQuery.isLoading || fixturesQuery.isLoading,
    isError: fixturesQuery.isLoadingError,
    refetch: fixturesQuery.refetch,
    availableRounds,
    selectedRound,
    setSelectedRound: chooseRound,
    roundIndex,
    statusFilter: activeFilter,
    setStatusFilter,
    counts,
    canCopy,
    /** Primer partido de la lista que falta por predecir. */
    firstPendingId:
      counts.pending === 0
        ? null
        : (displayedFixtures.find((f) => isPendingFixture(f, localPredictions, activeGroupIsLocked))
            ?.matchId ?? null),
    /** Los partidos y las predicciones ya son los del servidor. */
    settled: settled && !seeking,
    displayedFixtures,
    predictionFor,
    handleQuickSign,
    handleFightPick,
    handleScorePick,
    retrySave: sendNow,
    saveStatus,
    saveErrorMsg,
    unsent: unsent.length,
    weeks,
    /** Lo elegido tarda demasiado en confirmarse. */
    slow,
    /** Lo elegido aún no lo ha confirmado el servidor. */
    pending: (matchId: number) => unsent.includes(String(matchId)),
    /** Y no por ir de camino: no hay red, el guardado ha fallado o tarda demasiado. */
    notSent: (matchId: number) =>
      (!online || slow || saveStatus === 'error') && unsent.includes(String(matchId)),
    discardedNotice: discarded.count > 0 ? discardedText(discarded.count, discarded.removed) : null,
    dismissDiscarded: () => setDiscarded(NOTHING_LOST),
    // El de ahora, no el de cuando se abrió: puede cerrarse con la hoja a la vista.
    selectedMatchForFriends:
      fixtures.find((f) => f.matchId === selectedMatchForFriends?.matchId) ??
      selectedMatchForFriends,
    setSelectedMatchForFriends,
  };
}
