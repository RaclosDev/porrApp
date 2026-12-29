import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import toast from 'react-hot-toast';
import { useActiveLeague, useLeagueMatches, useSession } from '../context/leagueData';
import { useMyLeaguePrediction, useMyPredictionLoad } from '../hooks/useLeaguePredictions';
import {
  CLOSED_TEXT,
  useBracketAutosave,
  useClosedParts,
  useDraftSettled,
  useReconnections,
} from '../hooks/useBracketAutosave';
import {
  baseOf,
  customBase,
  fitsSaved,
  isOwnBase,
  savedAt,
  type BracketDraft,
} from '../services/pendingDrafts';
import { OVERRIDDEN_TEXT } from '../utils/unsentMatchday';
import { undoToast } from '../utils/undoToast';
import { celebrate } from '../utils/celebrate';
import { readJsonDraft, removeDraft } from '../utils/drafts';
import {
  computeCustomBracketRounds,
  customRoundMatchIndex,
  splitCustomRounds,
  type CustomBracketMatchSlot,
} from '../utils/customBracket';
import {
  bracketResults,
  completeCustomPrediction,
  firstRoundPairs,
  keepClosed,
  missingCustomPicks,
  teamsByGroup,
} from '../utils/customBracketPrediction';
import { useCustomBracketData } from '../hooks/useCustomBracketData';
import CustomGroupsPicker from '../components/customBracket/CustomGroupsPicker';
import { nextLockText, useCustomLock } from '../hooks/useCustomLock';
import { HELD_LOST_TEXT, useHeldTaps } from '../hooks/useHeldTaps';
import ManageCompetitionLink from '../components/league/ManageCompetitionLink';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import InkStamp from '../components/InkStamp';
import BracketCanvas, { TeamSlot, type CanvasMatch } from '../components/BracketCanvas';
import { BracketFinalMatch } from '../components/BracketFinale';
import BracketTeamStatus from '../components/BracketTeamStatus';
import { useUnsavedChanges } from '../utils/unsavedChanges';
import BracketSaveStatus from '../components/tournament/BracketSaveStatus';

/** Texto para el lector de pantalla del equipo elegido en cada cruce. */
const PICK_LABELS = {
  picked: ' · tu predicción',
  hit: ' · tu predicción, acertada',
  miss: ' · tu predicción, fallada',
} as const;

const toCanvasMatch = (slot: CustomBracketMatchSlot): CanvasMatch<string | null> => ({
  home: slot.home,
  away: slot.isBye ? null : slot.away,
});

/** Lo elegido y aún sin guardar. */
interface StoredPicks extends BracketDraft {
  groups: Record<string, string[]>;
  picks: string[][];
}

/**
 * Pronóstico de un cuadro propio, con el mismo cuadro que el pronóstico del Mundial: el de una
 * competición personalizada o los cruces reales de un torneo oficial (Worlds de LoL…).
 */
export default function CustomBracket() {
  const { activeGroupId, userId, userName } = useSession();
  const owner = `${userId || userName}:${activeGroupId}`;
  const undo = useRef<Undo>(null);
  const [undoToasts] = useState(() => new Set<string>());
  // Fuera de esta pantalla ya no hay cuadro al que devolver las elecciones.
  useEffect(
    () => () => {
      undoToasts.forEach((id) => toast.dismiss(id));
      undoToasts.clear();
    },
    [undoToasts, owner],
  );
  return (
    // Uno por liga y persona: al cambiar no se arrastra lo elegido en la anterior.
    <LeagueCustomBracket key={owner} undoRef={undo} onUndoToast={(id) => undoToasts.add(id)} />
  );
}

interface UndoProps {
  undoRef: RefObject<Undo>;
  onUndoToast: (id: string) => void;
}

/** Un toque: quién pasa un cruce o quién ocupa un puesto de un grupo. */
type Tap =
  { round: number; tie: number; name: string } | { group: string; position: number; name: string };

/** Lo elegido sigue a la vista mientras el editor se abre otra vez al volver la red. */
function LeagueCustomBracket(props: UndoProps) {
  const { activeGroupId, userId, userName } = useSession();
  const reconnections = useReconnections('custom', activeGroupId, userId || userName);
  const [groups, setGroups] = useState<Record<string, string[]>>({});
  const [picks, setPicks] = useState<string[][]>([]);
  const [guided, setGuided] = useState(false);
  const [tab, setTab] = useState<number>();
  const [held, setHeld] = useState<Tap[]>([]);
  return (
    <CustomBracketEditor
      key={reconnections}
      {...props}
      guided={guided}
      onGuide={() => setGuided(true)}
      openTab={tab}
      onTab={setTab}
      groups={groups}
      setGroups={setGroups}
      picks={picks}
      setPicks={setPicks}
      held={held}
      setHeld={setHeld}
    />
  );
}

/** Las elecciones posteriores de quien deja de pasar un cruce. */
function pathAfter(picks: string[][], round: number, tie: number, removed: string | undefined) {
  const path: Slots = [];
  for (let next = round + 1, at = tie >> 1; removed && next < picks.length; next++, at >>= 1) {
    if (picks[next]?.[at] === removed) path.push({ round: next, tie: at, name: removed });
  }
  return path;
}

/** Cruces y grupos con los toques que esperan a que acabe un envío. */
function withTaps(
  stored: { picks: string[][]; groups: Record<string, string[]> },
  held: Tap[],
  sizeOf: (group: string) => number,
) {
  let { picks, groups } = stored;
  for (const tap of held) {
    if ('group' in tap) {
      groups = { ...groups, [tap.group]: placeInGroup(groups[tap.group], sizeOf(tap.group), tap) };
      continue;
    }
    const { round, tie, name } = tap;
    const removed = picks[round]?.[tie];
    if (removed === name) continue;
    const path = pathAfter(picks, round, tie, removed);
    picks = withSlots(picks, [tap, ...path.map((slot) => ({ ...slot, name: '' }))]);
  }
  return { picks, groups };
}

/** Coloca un equipo en un puesto del grupo y lo quita del puesto que ocupaba. */
function placeInGroup(
  current: string[] | undefined,
  size: number,
  { position, name }: { position: number; name: string },
) {
  const order = Array.from({ length: size }, (_, index) => current?.[index] ?? '');
  const previous = order.indexOf(name);
  if (name && previous !== -1) order[previous] = '';
  order[position] = name;
  return order;
}

/** Elecciones que se vuelven a poner al deshacer. */
type Slots = { round: number; tie: number; name: string }[];
/** El cuadro a la vista: se abre de nuevo al sumar lo de otro móvil, y «Deshacer» tiene que llegar a él. */
type Undo = ((slots: Slots) => boolean) | null;

const storedPicks = (data: { customRounds?: (string | null)[][] | null } | null | undefined) =>
  (data?.customRounds ?? []).map((round) => round.map((pick) => pick ?? ''));

const withSlots = (picks: string[][], slots: Slots) => {
  const next = picks.map((row) => [...(row ?? [])]);
  for (const { round, tie, name } of slots) (next[round] ??= [])[tie] = name;
  return next;
};

function CustomBracketEditor({
  undoRef,
  onUndoToast,
  groups,
  setGroups,
  picks,
  setPicks,
  guided,
  onGuide,
  openTab,
  onTab,
  held,
  setHeld,
}: UndoProps & {
  groups: Record<string, string[]>;
  setGroups: Dispatch<SetStateAction<Record<string, string[]>>>;
  picks: string[][];
  setPicks: Dispatch<SetStateAction<string[][]>>;
  /** Ya se ha enseñado cómo se rellena: sigue ahí hasta salir, o el cuadro subiría bajo el dedo. */
  guided: boolean;
  onGuide: () => void;
  openTab: number | undefined;
  onTab: (tab: number) => void;
  held: Tap[];
  setHeld: Dispatch<SetStateAction<Tap[]>>;
}) {
  const { activeGroupId, userId, userName } = useSession();
  const {
    activeGroupPoolFormat,
    activeGroupName,
    activeGroupIsLocked,
    activeGroupCustomCompetition,
    activeGroupAdminIds,
  } = useActiveLeague();
  const administers = activeGroupAdminIds?.some((id) => String(id) === String(userId));
  const { allGames } = useLeagueMatches();
  const official = !activeGroupCustomCompetition;
  const saved = useMyLeaguePrediction();
  const savedLoad = useMyPredictionLoad();
  const customLock = useCustomLock(activeGroupId);
  // Un torneo oficial siempre tiene cierre (su fecha o sus partidos), aunque aún no se conozca la fecha.
  const lock = official ? { ...customLock, configured: true } : customLock;
  // Solo hay un pronóstico por persona: se guarda con el nombre que ya tuviera o el del participante.
  const [predictionName, setPredictionName] = useState('');
  const [revision, setRevision] = useState(0);
  // Lo último cargado, no su identificador: al volver la red es la misma predicción con otro contenido.
  const [loaded, setLoaded] = useState<typeof saved>();
  const [draftRead, setDraftRead] = useState(false);
  // Abierto otra vez al volver la red: lo que había a la vista sigue ahí mientras se lee lo guardado.
  const [reopened] = useState(picks.length > 0 || Object.keys(groups).length > 0);
  const draftUser = userId || userName;
  const settled = useDraftSettled('custom', activeGroupId, draftUser);

  const {
    matches,
    logos,
    teams,
    loading: loadingData,
    error: loadError,
    retry: retryBracket,
  } = useCustomBracketData(activeGroupId, official, allGames);

  useEffect(() => {
    // Con un envío en camino, lo leído es de antes: se enseñaría (y se enviaría) sin ese último cambio.
    if (!settled || !saved || saved === loaded || revision > 0) return;
    setLoaded(saved);
    setGroups(saved.data?.groups ?? {});
    setPicks(storedPicks(saved.data));
    setPredictionName(saved.predictionName ?? '');
  }, [settled, saved, loaded, revision, setGroups, setPicks]);

  const groupTeams = useMemo(() => teamsByGroup(teams), [teams]);
  const firstRound = useMemo(() => firstRoundPairs(matches, official), [matches, official]);
  const { realWinners, eliminatedAt, decidedRounds } = useMemo(
    () => bracketResults(matches),
    [matches],
  );

  // Lo que se ve: con un envío en camino, también lo tocado después.
  const shown = useMemo(
    () => withTaps({ picks, groups }, held, (group) => groupTeams[group]?.length ?? 0),
    [picks, groups, held, groupTeams],
  );
  const displayRounds = useMemo(
    () => computeCustomBracketRounds(firstRound, shown.picks),
    [firstRound, shown],
  );
  const layout = useMemo(
    () => splitCustomRounds(displayRounds.map((round) => round.matches)),
    [displayRounds],
  );

  // Se abre en la primera ronda con partidos reales por jugar, como en los resultados.
  const currentRound = useMemo(() => {
    const semiIndex = layout.roundLabels.length - 1;
    const pending = displayRounds.findIndex((_, index) => !decidedRounds[index]);
    return pending < 0 ? semiIndex : Math.min(pending, semiIndex);
  }, [displayRounds, decidedRounds, layout.roundLabels.length]);

  const isFullBracket = activeGroupPoolFormat === 'FULL_BRACKET';
  const hasGroups = isFullBracket && Object.keys(groupTeams).length > 0;
  // Quien no tiene pronóstico no puede entrar cuando la competición ya ha empezado a cerrarse.
  const lateEntry = lock.anyLocked && !saved;
  const editable = !activeGroupIsLocked && !lock.fullyLocked && !lateEntry;
  // Sin cierre el servidor no guarda nada: no se elige hasta que lo haya.
  const pickable = editable && lock.configured;
  // Se guardó antes de que estuvieran todos los cruces: falta el cuadro, y solo hasta que empiece.
  const unfinished =
    !official &&
    Boolean(saved?.data) &&
    missingCustomPicks({
      firstRound,
      picks: storedPicks(saved?.data),
      groups: {},
      teamsByGroup: {},
      isFullBracket: false,
    }) !== '';
  // Un grupo que empezó antes de que esta persona lo predijera se queda vacío.
  const missed = Object.keys(groupTeams)
    .filter((group) => lock.groupLocked(group) && !saved?.data?.groups?.[group])
    .join('\n');
  const openTeams = useMemo(() => {
    const closed = new Set(missed.split('\n'));
    return Object.fromEntries(Object.entries(groupTeams).filter(([group]) => !closed.has(group)));
  }, [groupTeams, missed]);
  const bracketMissed =
    unfinished && Boolean(lock.state?.lockedPicks.some((round) => round.some(Boolean)));
  const guide =
    pickable && !bracketMissed && firstRound.length > 0 && (guided || !saved || unfinished);
  const keepGuide = useEffectEvent(onGuide);
  useEffect(() => {
    if (guide && draftRead) keepGuide();
  }, [guide, draftRead]);
  const finalRoundIndex = displayRounds.length - 1;
  const finalPick = shown.picks[finalRoundIndex]?.[0];
  const champion =
    layout.final &&
    finalPick &&
    (finalPick === layout.final.home || finalPick === layout.final.away)
      ? finalPick
      : null;

  // Elegir al campeón es el hito del cuadro: papelitos una vez por liga, y solo si lo ha elegido
  // la persona ahora (no al abrir un cuadro que ya tenía campeón).
  const hadChampion = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (loadingData) return;
    if (hadChampion.current === false && champion && revision > 0 && editable) {
      celebrate({ key: `custom-bracket:${activeGroupId}:champion` });
    }
    hadChampion.current = Boolean(champion);
  }, [champion, loadingData, revision, editable, activeGroupId]);

  const selectWinner = (round: number, match: number, name: string) => {
    if (picks[round]?.[match] === name) return;
    // El que deja de pasar tampoco sigue en las rondas siguientes: se avisa y se puede deshacer.
    const removed = picks[round]?.[match];
    const path = pathAfter(picks, round, match, removed);
    // Donde ya está cerrado no se puede quitar, y sin él aquí el cuadro sería imposible.
    if (removed && path.some((slot) => lock.pickLocked(slot.round, slot.tie))) {
      toast(`${removed} ya está en un cruce cerrado: no se puede cambiar`, { id: 'closed-path' });
      return;
    }
    const dropped = path.filter(
      (slot) => !displayRounds[slot.round]?.matches[slot.tie]?.isBye,
    ).length;
    if (removed && dropped > 0) {
      const id = undoToast(
        dropped === 1
          ? 'Se ha borrado 1 elección posterior'
          : `Se han borrado ${dropped} elecciones posteriores`,
        () => {
          if (!undoRef.current?.([{ round, tie: match, name: removed }, ...path]))
            throw new Error('Ya no se puede deshacer');
        },
        { undoneMessage: 'Elecciones recuperadas' },
      );
      onUndoToast(id);
    }
    setRevision((current) => current + 1);
    setPicks((current) =>
      withSlots(current, [
        { round, tie: match, name },
        ...path.map((slot) => ({ ...slot, name: '' })),
      ]),
    );
  };
  useEffect(() => {
    if (!draftRead) return;
    undoRef.current = (slots) => {
      // Puede haber empezado un cruce, o haber caído ese equipo en otro dispositivo.
      const [{ round, tie, name }] = slots;
      const match = displayRounds[round]?.matches[tie];
      const closed = slots.some((slot) => lock.pickLocked(slot.round, slot.tie));
      if (!pickable || closed || (match?.home !== name && match?.away !== name)) return false;
      setRevision((current) => current + 1);
      setPicks((current) => withSlots(current, slots));
      return true;
    };
    return () => {
      undoRef.current = null;
    };
  });

  // Hasta leer lo guardado y lo que faltaba por enviar, los toques esperan: lo pisarían.
  const tap = useHeldTaps(held, setHeld, draftRead, (next) => {
    const lost = () => toast.error(HELD_LOST_TEXT, { id: 'held-lost' });
    if ('group' in next) {
      const { group, position, name } = next;
      const teamsNow = groupTeams[group] ?? [];
      const known = !name || teamsNow.some((team) => team === name);
      if (!pickable || lock.groupLocked(group) || !known) return lost();
      setRevision((current) => current + 1);
      setGroups((current) => ({
        ...current,
        [group]: placeInGroup(current[group], teamsNow.length, { position, name }),
      }));
      return;
    }
    const { round, tie, name } = next;
    const pair = computeCustomBracketRounds(firstRound, picks)[round]?.matches[tie];
    const playing = pair?.home === name || pair?.away === name;
    if (!pickable || bracketMissed || lock.pickLocked(round, tie) || !playing) return lost();
    selectWinner(round, tie, name);
  });

  /** Casilla de un equipo; al pulsarla pasa a la siguiente ronda. */
  const renderPickSlot = (
    slot: CustomBracketMatchSlot | null | undefined,
    roundIndex: number,
    matchIndex: number,
    isHome: boolean,
  ) => {
    if (!slot) return <TeamSlot name={null} />;
    const name = isHome ? slot.home : slot.isBye ? null : slot.away;
    const label = name ?? (isHome ? slot.homePlaceholder : slot.awayPlaceholder);
    const picked = Boolean(name && !slot.isBye && shown.picks[roundIndex]?.[matchIndex] === name);
    const qualified = Boolean(name && realWinners[roundIndex]?.has(name));
    const outRound = name ? eliminatedAt.get(name) : undefined;
    const eliminated = !qualified && outRound != null && outRound <= roundIndex;
    const outcome = !picked
      ? null
      : qualified
        ? 'hit'
        : eliminated || decidedRounds[roundIndex]
          ? 'miss'
          : 'picked';
    const classes = [outcome ? `is-${outcome}` : '', eliminated && !picked ? 'is-out' : '']
      .filter(Boolean)
      .join(' ');
    return (
      <TeamSlot
        name={label}
        logo={name ? logos[name] : null}
        placeholder={!name}
        pressed={picked}
        className={classes}
        onClick={
          pickable &&
          !bracketMissed &&
          name &&
          !slot.isBye &&
          !lock.pickLocked(roundIndex, matchIndex)
            ? () => tap({ round: roundIndex, tie: matchIndex, name })
            : undefined
        }
        rightContent={
          <>
            {outcome && <span className="sr-only">{PICK_LABELS[outcome]}</span>}
            <BracketTeamStatus
              outcome={qualified ? 'qualified' : eliminated ? 'eliminated' : null}
            />
          </>
        }
      />
    );
  };

  // Lo elegido se queda en el dispositivo hasta que se guarda: a medias, una recarga lo perdía todo.
  const ready =
    settled && !savedLoad.loading && !savedLoad.failed && !loadingData && Boolean(lock.state);
  useEffect(() => {
    if (!ready || !activeGroupId || draftRead) return;
    setDraftRead(true);
    const draft = readJsonDraft('custom', activeGroupId, draftUser) as StoredPicks | undefined;
    if (!draft) return;
    const discard = () => removeDraft('custom', activeGroupId, draftUser);
    // Si se guardó desde otro sitio, manda lo del servidor.
    const server = baseOf('custom', saved?.data);
    if (
      !Array.isArray(draft.picks) ||
      (!isOwnBase(draft, server, savedAt(saved)) && !fitsSaved('custom', draft, server))
    ) {
      if (draft.picks) toast(OVERRIDDEN_TEXT, { id: 'overridden' });
      discard();
      return;
    }
    if (!editable || bracketMissed) {
      discard();
      toast.error(CLOSED_TEXT, { id: `closed-${activeGroupId}` });
      return;
    }
    setGroups(draft.groups ?? {});
    // Un hueco en la lista se guarda como `null`.
    setPicks(draft.picks.map((round) => (round ?? []).map((pick) => pick ?? '')));
    setRevision((current) => current + 1);
  }, [
    ready,
    activeGroupId,
    draftRead,
    draftUser,
    editable,
    bracketMissed,
    saved,
    setGroups,
    setPicks,
  ]);

  const completeData = useMemo(
    () =>
      // Sin saber si hay cruces no se pueden dar por buenos los grupos solos.
      loadError
        ? null
        : completeCustomPrediction({
            firstRound,
            picks,
            groups,
            teamsByGroup: openTeams,
            isFullBracket,
            userName,
            predictionName,
          }),
    [loadError, firstRound, groups, isFullBracket, picks, predictionName, openTeams, userName],
  );

  const autosave = useBracketAutosave({
    kind: 'custom',
    groupId: activeGroupId,
    user: draftUser,
    revision: draftRead ? revision : 0,
    enabled: pickable,
    data: completeData,
    saved: loaded?.data,
    picks: { groups, picks },
  });
  useClosedParts({
    kind: 'custom',
    groupId: activeGroupId,
    user: draftUser,
    active: draftRead && revision > 0,
    closed: !editable || bracketMissed,
    restore: () => {
      setRevision(0);
      setGroups(saved?.data?.groups ?? {});
      setPicks(storedPicks(saved?.data));
    },
    keep: (draft) => {
      const kept = keepClosed({
        firstRound,
        picks,
        groups,
        saved: saved?.data,
        base: customBase(draft),
        pickLocked: lock.pickLocked,
        groupLocked: lock.groupLocked,
      });
      if (kept) {
        setRevision((current) => current + 1);
        setGroups(kept.groups);
        setPicks(kept.picks);
      }
      return kept;
    },
  });
  // Completo se guarda solo, ahora o al volver la red; a medias, al salir no cuenta.
  useUnsavedChanges(
    pickable && revision > 0 && !completeData,
    'Tu predicción no cuenta hasta completarla. Lo elegido se queda en este dispositivo.',
  );

  const closes = pickable && nextLockText(lock.state, saved, null, true);
  const missing =
    (revision > 0 || unfinished) && pickable && !bracketMissed && !loadError && !completeData
      ? missingCustomPicks({ firstRound, picks, groups, teamsByGroup: openTeams, isFullBracket })
      : '';

  if (savedLoad.failed) {
    return <LoadError message="No se pudo cargar tu porra guardada." onRetry={savedLoad.retry} />;
  }
  if (savedLoad.loading) return <PaperLoading label="Cargando tu predicción…" />;
  if (lock.failed)
    return <LoadError message="No se pudo cargar el cierre del cuadro." onRetry={lock.retry} />;
  if (!draftRead && !reopened) return <PaperLoading label="Cargando tu predicción…" />;

  return (
    <section className="view-section active block" aria-label={`Predicción de ${activeGroupName}`}>
      {closes && <p className="text-center text-muted text-[0.875rem] m-0">{closes}</p>}
      {pickable && (firstRound.length > 0 || hasGroups) && (
        <p className="text-center text-muted text-[0.875rem] mb-[15px] min-h-[1.5em]" role="status">
          <BracketSaveStatus fixed {...autosave} status={settled ? autosave.status : 'saving'} />
        </p>
      )}
      {missing && (
        <p className="custom-bracket-missing content-in" role="status">
          <strong>{revision > 0 ? 'Sin guardar:' : 'Tu cuadro:'}</strong> {missing}
        </p>
      )}
      {editable && lock.state && !pickable && (firstRound.length > 0 || hasGroups) && (
        <div className="paper-panel album-sheet p-4 mb-6 max-w-145 mx-auto text-center">
          <p className="m-0" role="status">
            {lock.state.mode === 'FIRST_MATCH'
              ? administers
                ? 'Se abre al poner fecha al primer partido.'
                : 'Se abre cuando el administrador ponga fecha al primer partido.'
              : administers
                ? 'Se abre al elegir cuándo se cierra.'
                : 'Se abre cuando el administrador elija cuándo se cierra.'}
          </p>
          <ManageCompetitionLink
            label={
              lock.state.mode !== 'FIRST_MATCH'
                ? 'Elegir cierre'
                : matches.length > 0
                  ? 'Poner fecha'
                  : undefined
            }
          />
        </div>
      )}
      {lock.state?.ownMove && (
        <p className="paper-panel album-sheet p-4 mb-6 max-w-145 mx-auto text-center" role="status">
          Moviste la fecha o quitaste el resultado de un partido con predicciones ya cerradas:{' '}
          {saved ? 'ahí ya no puedes cambiar la tuya.' : 'ya no puedes enviar la tuya.'}
        </p>
      )}
      {lateEntry && !lock.fullyLocked && !lock.state?.ownMove && (
        <p className="paper-panel album-sheet p-4 mb-6 max-w-145 mx-auto text-center" role="status">
          La competición ya ha empezado: no se admiten predicciones nuevas.
        </p>
      )}
      {bracketMissed && editable && !lock.state?.ownMove && (
        <p className="paper-panel album-sheet p-4 mb-6 max-w-145 mx-auto text-center" role="status">
          El cuadro ya ha empezado: cuenta lo que tenías.
        </p>
      )}
      {(activeGroupIsLocked || lock.fullyLocked) && (
        <p className="flex items-center justify-center gap-3 mb-[15px] text-[0.9375rem] text-muted">
          <InkStamp>Predicción cerrada</InkStamp>
        </p>
      )}
      {loadError && (
        <div className="paper-panel album-sheet">
          <LoadError message="No se pudo cargar el cuadro." onRetry={retryBracket} />
        </div>
      )}
      {loadingData && <PaperLoading label="Cargando cuadro del torneo…" />}

      {!loadingData && hasGroups && (
        <CustomGroupsPicker
          teamsByGroup={groupTeams}
          groups={shown.groups}
          logos={logos}
          canEdit={(group) => pickable && !bracketMissed && !lock.groupLocked(group)}
          onSelect={(group, position, name) => tap({ group, position, name })}
        />
      )}

      {!loadingData && !loadError && (
        <>
          <div className="section-header mb-7.5 text-center">
            <h1 className="m-0 poster-title">Eliminatorias</h1>
            {guide && (
              <p className="text-muted mt-2 text-[0.9375rem]">
                Pulsa un equipo para pasarlo a la siguiente ronda
              </p>
            )}
            {/* Lo elegido ya se ve en el cuadro; la leyenda solo explica los colores de acierto. */}
            {shown.picks.some((round) => round.some(Boolean)) && decidedRounds.some(Boolean) && (
              <ul className="pick-legend" aria-label="Leyenda del cuadro">
                <li>
                  <span className="pick-legend-swatch is-hit" aria-hidden="true" />
                  Acertada
                </li>
                <li>
                  <span className="pick-legend-swatch is-miss" aria-hidden="true" />
                  Fallada
                </li>
              </ul>
            )}
          </div>

          {!firstRound.length && (
            <p className="paper-panel album-sheet p-5 text-center max-w-145 mx-auto">
              {official
                ? 'Aún no hay cruces del cuadro: podrás hacer tu predicción cuando termine la fase previa.'
                : hasGroups && editable && lock.state?.mode !== 'FIRST_MATCH'
                  ? 'El cuadro se rellena cuando se creen los cruces.'
                  : 'Aún no hay cruces.'}
            </p>
          )}

          {layout.final && (
            <BracketCanvas
              leftRounds={layout.left.map((round) => round.map(toCanvasMatch))}
              rightRounds={layout.right.map((round) => round.map(toCanvasMatch))}
              roundLabels={layout.roundLabels}
              defaultRound={currentRound}
              openTab={openTab}
              onTab={onTab}
              centerLabel={layout.roundLabels.length ? 'Semifinales y final' : 'Final'}
              renderSlot={(_, { side, roundIndex, matchIndex, isHome }) =>
                renderPickSlot(
                  layout[side][roundIndex]?.[matchIndex],
                  roundIndex,
                  customRoundMatchIndex(layout, side, roundIndex, matchIndex),
                  isHome,
                )
              }
              renderFinal={() => (
                <BracketFinalMatch
                  editable={pickable && !bracketMissed}
                  home={renderPickSlot(layout.final, finalRoundIndex, 0, true)}
                  away={renderPickSlot(layout.final, finalRoundIndex, 0, false)}
                  champion={
                    <TeamSlot
                      name={champion}
                      logo={champion ? logos[champion] : null}
                      placeholder={!champion}
                    />
                  }
                />
              )}
            />
          )}
        </>
      )}
    </section>
  );
}
