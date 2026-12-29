import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import toast from 'react-hot-toast';
import { useActiveLeague, useLeagueMatches, useSession } from '../context/leagueData';
import { useMyLeaguePrediction, useMyPredictionLoad } from '../hooks/useLeaguePredictions';
import { useCustomLock } from '../hooks/useCustomLock';
import {
  useBracketAutosave,
  useClosedParts,
  useDraftSettled,
  useReconnections,
} from '../hooks/useBracketAutosave';
import { HELD_LOST_TEXT, useHeldTaps } from '../hooks/useHeldTaps';
import { readJsonDraft, removeDraft } from '../utils/drafts';
import {
  gamesFromSaved,
  keepClosedTies,
  knockoutPrediction,
  logosOf,
  mergeKnockoutDraft,
  picksFromSaved,
  type KnockoutDraft,
  type KnockoutPicks,
  type SeriesGames,
} from '../utils/knockoutDraw';
import { savedAt } from '../services/pendingDrafts';
import { discardedText, OVERRIDDEN_TEXT } from '../utils/unsentMatchday';
import { isNbaCompetition } from '../utils/nbaPlayoffs';
import KnockoutDrawBoard from '../components/knockout/KnockoutDrawBoard';
import KnockoutDrawPending from '../components/knockout/KnockoutDrawPending';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import InkStamp from '../components/InkStamp';
import BracketSaveStatus from '../components/tournament/BracketSaveStatus';

const START = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/**
 * Predicción de unas eliminatorias que se sortean ronda a ronda (Champions, Copa del Rey…): tras cada
 * sorteo se elige quién pasa cada cruce. Se guarda sola y cada ronda se cierra al empezar. En los
 * playoffs de la NBA se elige quién gana cada serie y en cuántos partidos.
 */
export default function KnockoutDrawPredictor() {
  const { activeGroupId, userId, userName } = useSession();
  // Una por liga y persona: al cambiar no se arrastra lo elegido en la anterior.
  return <LeagueKnockoutDraw key={`${userId || userName}:${activeGroupId}`} />;
}

/** Un toque en un cruce: quién pasa (`team`) o en cuántos partidos (`games`). */
type Tap = { round: number; tie: number } & ({ team: string | null } | { games: number | null });

/** Lo que se ve con los toques que esperan a que acabe un envío. */
function withTaps(picks: KnockoutPicks, games: SeriesGames, held: Tap[]) {
  if (held.length === 0) return { picks, games };
  const nextPicks = picks.map((round) => [...round]);
  const nextGames = games.map((round) => [...round]);
  for (const tap of held) {
    const chosen = (nextPicks[tap.round] ??= []);
    const lengths = (nextGames[tap.round] ??= []);
    if ('games' in tap) lengths[tap.tie] = tap.games;
    else {
      if (chosen[tap.tie] !== tap.team) lengths[tap.tie] = null;
      chosen[tap.tie] = tap.team;
    }
  }
  return { picks: nextPicks, games: nextGames };
}

/** Lo que se está viendo sigue a la vista mientras el editor se abre otra vez. */
interface View {
  picks: KnockoutPicks;
  games: SeriesGames;
  round: string | null;
}

function LeagueKnockoutDraw() {
  const { activeGroupId, userId, userName } = useSession();
  const reconnections = useReconnections('knockout', activeGroupId, userId || userName);
  // Y se abre otra vez si al guardar había cruces cambiados desde otro dispositivo.
  const [merges, setMerges] = useState(0);
  const [picks, setPicks] = useState<KnockoutPicks>([]);
  const [games, setGames] = useState<SeriesGames>([]);
  const [round, setRound] = useState<string | null>(null);
  const [held, setHeld] = useState<Tap[]>([]);
  return (
    <KnockoutDrawEditor
      key={`${reconnections}:${merges}`}
      onMerged={() => setMerges((value) => value + 1)}
      view={{ picks, games, round }}
      setPicks={setPicks}
      setGames={setGames}
      onRound={setRound}
      held={held}
      setHeld={setHeld}
    />
  );
}

function KnockoutDrawEditor({
  onMerged,
  view: { picks, games, round: shownRound },
  setPicks,
  setGames,
  onRound,
  held,
  setHeld,
}: {
  onMerged: () => void;
  view: View;
  setPicks: Dispatch<SetStateAction<KnockoutPicks>>;
  setGames: Dispatch<SetStateAction<SeriesGames>>;
  onRound: (round: string) => void;
  held: Tap[];
  setHeld: Dispatch<SetStateAction<Tap[]>>;
}) {
  const { activeGroupId, userId, userName } = useSession();
  const user = userId || userName;
  const { activeGroupName, activeGroupIsLocked, activeCompetitionExternalId, leagueKind } =
    useActiveLeague();
  const { allGames } = useLeagueMatches();
  // En una temporada completa la pestaña ya dice qué es: sin título.
  const inSeason = leagueKind === 'season';
  const nba = isNbaCompetition(activeCompetitionExternalId);
  const saved = useMyLeaguePrediction();
  const savedLoad = useMyPredictionLoad();
  const lock = useCustomLock(activeGroupId);
  const rounds = useMemo(() => lock.state?.knockoutRounds ?? [], [lock.state]);
  const [revision, setRevision] = useState(0);
  // Lo último cargado, no su identificador: al volver la red es la misma predicción con otro contenido.
  const [loaded, setLoaded] = useState<{ saved: typeof saved; ties: string }>();
  /** Lo que había guardado al hacer el último cambio. */
  const [before, setBefore] = useState(saved);
  const editable = !activeGroupIsLocked && !lock.fullyLocked;
  const settled = useDraftSettled('knockout', activeGroupId, user);
  const ready = settled && !savedLoad.loading && !savedLoad.failed;

  // Se cargan las elecciones guardadas una vez se conocen los cruces, sin pisar lo que se esté cambiando.
  // Lo que se eligió sin red y no llegó a guardarse va por encima. Antes de pintar: de ellas sale la ronda que se abre.
  useLayoutEffect(() => {
    if (!ready || revision > 0 || rounds.length === 0) return;
    const ties = rounds.map((round) => round.ties.length).join(',');
    if (loaded && loaded.saved === saved && loaded.ties === ties) return;
    setLoaded({ saved, ties });
    const draft = readJsonDraft('knockout', activeGroupId, user) as KnockoutDraft | undefined;
    if (draft) {
      const locked = (round: number, tie: number) => !editable || lock.pickLocked(round, tie);
      const merged = mergeKnockoutDraft(rounds, locked, draft, saved?.data, savedAt(saved));
      setPicks(merged.picks);
      setGames(merged.games);
      if (merged.discarded > 0) toast.error(discardedText(merged.discarded));
      if (merged.overridden > 0) toast(OVERRIDDEN_TEXT, { id: 'overridden' });
      if (merged.changed) setRevision(1);
      else removeDraft('knockout', activeGroupId, user);
      return;
    }
    const savedPicks = picksFromSaved(rounds, saved?.data?.customRounds);
    setPicks(savedPicks);
    setGames(gamesFromSaved(rounds, savedPicks, saved?.data?.customSeriesGames));
  }, [
    ready,
    saved,
    rounds,
    loaded,
    revision,
    activeGroupId,
    user,
    editable,
    lock,
    setPicks,
    setGames,
  ]);

  const hadPicks = Boolean(saved?.data?.customRounds?.length);
  const logos = useMemo(() => logosOf(allGames), [allGames]);
  const data = useMemo(
    () => knockoutPrediction(rounds, picks, userName, saved?.predictionName ?? '', games, hadPicks),
    [rounds, picks, userName, saved?.predictionName, games, hadPicks],
  );

  const choose = (round: number, tie: number, team: string | null) => {
    setBefore(saved);
    setRevision((value) => value + 1);
    setPicks((current) => {
      const next = rounds.map((item, index) =>
        item.ties.map((_, position) => current[index]?.[position] ?? null),
      );
      next[round][tie] = team;
      return next;
    });
    // Cambiar de ganador deja sin elegir en cuántos partidos.
    if (picks[round]?.[tie] !== team) setSeriesGames(round, tie, null, false);
  };

  const setSeriesGames = (round: number, tie: number, value: number | null, bump = true) => {
    if (bump) {
      setBefore(saved);
      setRevision((current) => current + 1);
    }
    setGames((current) => {
      const next = rounds.map((item, index) =>
        item.ties.map((_, position) => current[index]?.[position] ?? null),
      );
      if (next[round]) next[round][tie] = value;
      return next;
    });
  };

  // Hasta tener lo guardado, los toques esperan: se enviaría solo eso y lo demás se borraría.
  const tap = useHeldTaps(held, setHeld, Boolean(loaded), (next) => {
    const { round, tie } = next;
    const pair = rounds[round]?.ties[tie];
    const team = 'team' in next ? next.team : picks[round]?.[tie];
    const open = editable && pair && !lock.pickLocked(round, tie);
    if (!open || ('team' in next ? team && team !== pair.home && team !== pair.away : !team)) {
      toast.error(HELD_LOST_TEXT, { id: 'held-lost' });
    } else if ('team' in next) choose(round, tie, next.team);
    else setSeriesGames(round, tie, next.games);
  });
  const shown = withTaps(picks, games, held);

  const autosave = useBracketAutosave({
    kind: 'knockout',
    groupId: activeGroupId,
    user,
    revision,
    enabled: editable,
    data,
    // De donde salió lo que hay en pantalla, no lo último leído: el servidor conserva lo que aquí no se llegó a ver.
    saved: loaded?.saved?.data,
    picks: { picks, games },
  });
  useClosedParts({
    kind: 'knockout',
    groupId: activeGroupId,
    user,
    active: ready && revision > 0,
    closed: !editable,
    restore: () => {
      setRevision(0);
      setLoaded(undefined);
    },
    keep: (draft) => {
      const kept = keepClosedTies(
        rounds,
        lock.pickLocked,
        { picks, games },
        draft.base,
        saved?.data,
      );
      if (kept) {
        setRevision((value) => value + 1);
        setPicks(kept.picks);
        setGames(kept.games);
      }
      return kept;
    },
  });

  // El servidor respeta los cruces que otro dispositivo cambió mientras tanto: se enseñan los suyos.
  const merged =
    revision > 0 &&
    autosave.status === 'saved' &&
    saved !== before &&
    rounds.some((round, at) => {
      const now = picksFromSaved(rounds, saved?.data?.customRounds)[at];
      return round.ties.some((_, tie) => (now?.[tie] ?? null) !== (picks[at]?.[tie] ?? null));
    });
  useEffect(() => {
    if (merged) onMerged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merged]);

  if (savedLoad.failed) {
    return <LoadError message="No se pudo cargar tu porra guardada." onRetry={savedLoad.retry} />;
  }
  if (savedLoad.loading) return <PaperLoading label="Cargando tu predicción…" />;

  return (
    <section className="view-section active block" aria-label={`Predicción de ${activeGroupName}`}>
      <div className={inSeason ? 'sr-only' : 'section-header mb-5 text-center'}>
        <h1 className="m-0 poster-title">{nba ? 'Playoffs NBA' : 'Eliminatorias'}</h1>
        {rounds.some((round) => round.ties.length > 0) && (
          <p className="text-muted mt-2 text-[0.9375rem]">
            {nba
              ? 'Elige quién gana cada serie y en cuántos partidos.'
              : 'Elige quién pasa cada cruce.'}
          </p>
        )}
      </div>

      {editable && (
        <p className="text-center text-muted text-[0.875rem] mb-[15px] min-h-[1.5em]" role="status">
          <BracketSaveStatus
            fixed
            {...autosave}
            status={
              settled ? (autosave.status ?? (data && revision === 0 ? 'saved' : null)) : 'saving'
            }
          />
        </p>
      )}

      {(activeGroupIsLocked || lock.fullyLocked) && (
        <p className="flex items-center justify-center gap-3 mb-[15px] text-[0.9375rem] text-muted">
          <InkStamp>Predicción cerrada</InkStamp>
        </p>
      )}

      {!lock.state &&
        (lock.failed ? (
          <LoadError message="No se pudieron cargar los cruces." onRetry={lock.retry} />
        ) : (
          <PaperLoading label="Cargando cruces…" />
        ))}
      {lock.state &&
        (rounds.length === 0 || (nba && rounds.every((round) => !round.ties.length))) &&
        (nba ? (
          <p className="m-0 p-5 text-center text-muted">
            {lock.state.playoffsStart
              ? `Los playoffs empiezan el ${START.format(new Date(lock.state.playoffsStart))} con el play-in. Podrás predecir cada serie en cuanto se conozcan sus dos equipos.`
              : 'Los playoffs aún no tienen cruces: podrás predecir cada serie en cuanto se conozcan sus dos equipos.'}
          </p>
        ) : (
          <KnockoutDrawPending externalId={activeCompetitionExternalId} />
        ))}
      {rounds.length > 0 && !loaded && picks.length === 0 && (
        <PaperLoading label="Cargando tu predicción…" />
      )}
      {rounds.length > 0 && (loaded || picks.length > 0) && (
        <KnockoutDrawBoard
          rounds={rounds}
          matches={allGames}
          logos={logos}
          picks={shown.picks}
          openRound={shownRound}
          onRound={onRound}
          onPick={editable ? (round, tie, team) => tap({ round, tie, team }) : undefined}
          games={shown.games}
          onGames={editable ? (round, tie, games) => tap({ round, tie, games }) : undefined}
          isLocked={lock.pickLocked}
          nextLockAt={lock.state?.nextLockAt}
        />
      )}
    </section>
  );
}
