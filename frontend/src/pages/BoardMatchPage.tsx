import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import PaperLoading from '../components/PaperLoading';
import LeagueUnavailable from '../components/LeagueUnavailable';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import MatchSheet from '../components/board/MatchSheet';
import { keptForms } from '../components/board/sheet/keptForms';
import type { SheetActions } from '../components/board/sheet/sheetTypes';
import { chooseWithArrows } from '../components/board/radioKeys';
import NewMatch from '../components/board/NewMatch';
import { matchCard } from '../components/board/boardCards';
import { nameMap } from '../components/board/boardFormat';
import { withoutMatch } from '../components/board/boardOptimistic';
import { shareResult } from '../components/board/shareCard';
import { useBoardLeague } from '../hooks/useBoardLeague';
import {
  addEntry,
  deleteEntry,
  deleteMatch,
  editEntry,
  finishMatch,
  regroupMatch,
  rematch,
  reopenMatch,
  setMatchFields,
  type BoardMatch,
} from '../services/endpoints/board';
import { ApiError, isApiError } from '../services/apiError';
import { boardMatchQuery } from '../services/leagueScreenQueries';
import { queryKeys } from '../services/queryKeys';
import { useWakeLock } from '../hooks/useWakeLock';
import { useLivePollInterval } from '../services/socketStatus';
import { confirmAction } from '../utils/confirmAction';
import { errorMessage } from '../utils/errors';
import { copyWithToast } from '../utils/leagueInvite';
import { newRequestId } from '../utils/requestId';

/** Partida: con `?m=` la hoja de esa partida; sin nada, empezar una nueva. */
export default function BoardMatchPage({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const [params] = useSearchParams();
  const matchId = params.get('m');
  const { league, query } = board;

  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <LeagueUnavailable error={query.error} onRetry={() => query.refetch()} />;

  return (
    <BoardPeople league={league}>
      <section className="poker board board-play">
        {matchId ? (
          <SheetView key={matchId} board={board} matchId={matchId} />
        ) : (
          <>
            <header className="create-league-header tracker-head">
              <div>
                <h1 className="m-0 poster-title text-[1.75rem] text-[var(--text-main)]">
                  Nueva partida
                </h1>
                <p className="create-league-progress">{league.name}</p>
              </div>
              <Link to="/" className="glass-btn create-league-small-btn">
                Volver a la mesa
              </Link>
            </header>
            <NewMatch board={board} league={league} />
          </>
        )}
      </section>
    </BoardPeople>
  );
}

interface FieldsDraft {
  fields: Record<string, string>;
  sideFields: Record<number, Record<string, string>>;
}

/** Sin tocar nada este rato, el móvil de quien apunta vuelve a apagar la pantalla. */
const SCREEN_IDLE_MS = 15 * 60_000;

const GONE = 'Esta partida ya no existe: la han quitado';

function SheetView({
  board,
  matchId,
}: {
  board: ReturnType<typeof useBoardLeague>;
  matchId: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const league = board.league!;
  const names = useMemo(() => nameMap(league.players), [league.players]);
  const [regrouping, setRegrouping] = useState(false);
  const match = useQuery({
    ...boardMatchQuery(board.id, matchId),
    refetchInterval: useLivePollInterval(),
  });
  // Solo en el móvil que apunta, no en el de todos los que tienen la hoja abierta.
  const [scoring, setScoring] = useState(false);
  useWakeLock(scoring && match.data?.status === 'PLAYING', SCREEN_IDLE_MS);
  // Con otros lados la hoja empieza de nuevo: si había algo escrito, se dice.
  const sidesKey = match.data?.sides.map((side) => side.id).join() ?? '';
  const writing = useRef<{ sides: string; unsaved: boolean } | null>(null);
  const onUnsaved = useCallback(
    (unsaved: boolean) => {
      if (writing.current?.unsaved && writing.current.sides !== sidesKey) {
        toast.error('Han cambiado los equipos: lo que escribías no está guardado');
      }
      writing.current = { sides: sidesKey, unsaved };
    },
    [sidesKey],
  );
  const kept = useMemo(() => keptForms(board.id, matchId, sidesKey), [board.id, matchId, sidesKey]);
  // Datos extra escritos y sin enviar, y la cola que evita dos escrituras con la misma versión.
  const fieldsDraft = useRef<FieldsDraft | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // Los que quedaron a medias la otra vez salen con lo siguiente que se envíe.
  useEffect(() => {
    const edits = kept.read('fields')?.value as
      { fields: FieldsDraft['fields']; sides: FieldsDraft['sideFields'] } | undefined;
    if (edits) fieldsDraft.current = { fields: edits.fields, sideFields: edits.sides };
  }, [kept]);

  // La clave de un apunte y la de la revancha: repetir lo mismo tras perderse la respuesta no lo duplica.
  const entryKey = useRef<{ content: string; id: string } | null>(null);
  const savedKey = useRef<string | null>(null);
  const rematchKey = useRef<string | null>(null);
  // Otro ha quitado la partida con la hoja abierta: se dice una vez y se vuelve a la mesa.
  const toldGone = useRef(false);
  const gone = !!match.data && isApiError(match.error, 404);
  useEffect(() => {
    if (!gone) return;
    if (!toldGone.current) toast.error(GONE);
    toldGone.current = true;
    navigate('/', { replace: true });
  }, [gone, navigate]);

  if (match.isPending) return <PaperLoading label="Cargando la partida" />;
  if (!match.data) return <LeagueUnavailable error={match.error} onRetry={() => match.refetch()} />;
  const current: BoardMatch = match.data;
  const id = current.id;

  // La hoja tal como está ahora, no como estaba al pintar: toda escritura lleva su versión.
  const latestSheet = () =>
    queryClient.getQueryData<BoardMatch>(queryKeys.boardMatch(board.id, matchId)) ?? current;
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    // Si otro móvil cambió la partida (409), se vuelve a pedir la hoja para que el reintento parta de la buena.
    const guarded = async () => {
      try {
        return await job();
      } catch (reason) {
        if (isApiError(reason, 409)) void match.refetch();
        if (isApiError(reason, 404)) {
          // Quien está escribiendo ve este aviso en vez del «no se pudo» de su apunte.
          toldGone.current = true;
          if (isApiError((await match.refetch()).error, 404)) throw new ApiError(404, GONE);
          toldGone.current = false;
        }
        throw reason;
      }
    };
    const sent = queue.current.then(guarded);
    queue.current = sent.catch(() => undefined);
    return sent;
  };
  const sendFields = async () => {
    const draft = fieldsDraft.current;
    if (!draft) return;
    fieldsDraft.current = null;
    // Lo tocado, encima de lo que la partida tiene ahora: lo que ha escrito otro no se pisa.
    const send = () => {
      const sheet = latestSheet();
      return setMatchFields(league.id, id, {
        expectedVersion: sheet.version,
        fields: { ...sheet.fields, ...draft.fields },
        sideFields: Object.fromEntries(
          sheet.sides
            .filter((side) => draft.sideFields[side.id])
            .map((side) => [side.id, { ...side.fields, ...draft.sideFields[side.id] }]),
        ),
      });
    };
    try {
      const next = await send().catch(async (reason: unknown) => {
        if (!isApiError(reason, 409)) throw reason;
        await match.refetch();
        return send();
      });
      queryClient.setQueryData(queryKeys.boardMatch(board.id, matchId), next);
    } catch (reason) {
      // Sigue pendiente, salvo que entretanto se haya escrito otra cosa.
      fieldsDraft.current ??= draft;
      throw reason;
    }
  };
  const write = (action: (version: number) => Promise<BoardMatch>, failure: string) =>
    board.changeMatch(
      () =>
        enqueue(async () => {
          await sendFields();
          const next = await action(latestSheet().version);
          entryKey.current = null;
          return next;
        }),
      failure,
    );

  const actions: SheetActions = {
    busy: board.busy,
    kept,
    add: async (values, seen) => {
      // Con el apunte ya a la vista, repetirlo es otra mano y no un reintento.
      const content = JSON.stringify([current.entries.length, values]);
      if (entryKey.current?.content !== content) entryKey.current = { content, id: newRequestId() };
      const clientRequestId = entryKey.current.id;
      const added = await write(async (expectedVersion) => {
        // La ronda de otro puede haber llegado ya a esta hoja: con su versión, se sumaría dos veces.
        if (
          seen !== undefined &&
          latestSheet().entries.length > seen &&
          savedKey.current !== clientRequestId
        ) {
          throw new ApiError(409, 'Alguien ha apuntado a la vez: revisa la hoja');
        }
        const next = await addEntry(league.id, id, { clientRequestId, expectedVersion, values });
        savedKey.current = clientRequestId;
        return next;
      }, 'No se pudo apuntar');
      if (added) setScoring(true);
      return !!added;
    },
    edit: async (entryId, values) =>
      !!(await write(
        (expectedVersion) => editEntry(league.id, id, entryId, { expectedVersion, values }),
        'No se pudo corregir',
      )),
    remove: async (entryId) =>
      !!(await write(
        (version) => deleteEntry(league.id, id, entryId, version),
        'No se pudo borrar',
      )),
    finish: async (points) =>
      !!(await write(
        (version) => finishMatch(league.id, id, version, undefined, points),
        'No se pudo terminar',
      )),
    reopen: () =>
      void board.changeMatch(() => enqueue(() => reopenMatch(league.id, id)), 'No se pudo reabrir'),
    rematch: async () => {
      const clientRequestId = (rematchKey.current ??= newRequestId());
      const next = await board.changeMatch(
        () => rematch(league.id, id, clientRequestId),
        'No se pudo empezar la revancha',
      );
      if (next) navigate(`/partida?m=${next.id}`);
    },
    newGame: () => navigate('/partida'),
    share: () => void shareResult(matchCard(current, names)),
    watchLink: () =>
      copyWithToast(
        `${window.location.origin}/ver/${current.watchToken}`,
        'Enlace copiado: quien lo abra ve la partida en directo, sin cuenta',
      ),
    deleteMatch: async () => {
      const confirmed = await confirmAction({
        title: current.status === 'PLAYING' ? '¿Quitar la partida?' : '¿Borrar la partida?',
        message: 'Se borra con todo lo apuntado y deja de contar en el ranking.',
        confirmLabel: 'Quitar',
      });
      if (!confirmed) return;
      // La partida sale de la Mesa y se vuelve a ella al momento. Si el servidor lo rechaza, la partida
      // vuelve a su lista y a su hoja, y se avisa; el ranking se recalcula con la respuesta.
      const deleting = board.runOptimistic(
        () => deleteMatch(league.id, id),
        'No se pudo quitar',
        (current) => withoutMatch(current, id),
      );
      navigate('/', { replace: true });
      if ((await deleting) === null) {
        navigate(`/partida?m=${id}`, { replace: true });
        return;
      }
      queryClient.removeQueries({ queryKey: queryKeys.boardMatch(board.id, id) });
      await board.refresh();
    },
    draftFields: (fields, sideFields) => {
      fieldsDraft.current = { fields, sideFields };
    },
    // Sin `busy`: desactivar los botones aquí se comería el toque que ha sacado el foco del campo.
    saveFields: () =>
      enqueue(sendFields).then(
        () => true,
        (reason: unknown) => {
          toast.error(errorMessage(reason, 'No se pudieron guardar'));
          return false;
        },
      ),
    regroup:
      current.rules.teams === 'TEAMS' || current.rules.teams === 'FACTIONS'
        ? () => setRegrouping(true)
        : undefined,
  };

  return (
    <>
      <header className="create-league-header tracker-head">
        <div>
          <h1 className="m-0 poster-title text-[1.75rem] text-[var(--text-main)]">
            {current.gameName}
          </h1>
          <p className="create-league-progress">
            {current.status === 'PLAYING' ? 'En juego' : 'Terminada'} · {league.name}
          </p>
        </div>
        <div className="flex gap-2">
          {current.tournamentRound && (
            <Link to={`/torneo?n=${current.nightId}`} className="glass-btn create-league-small-btn">
              Torneo
            </Link>
          )}
          <Link to="/" className="glass-btn create-league-small-btn">
            Mesa
          </Link>
        </div>
      </header>
      {regrouping && (
        <Regroup
          match={current}
          names={names}
          busy={board.busy}
          onCancel={() => setRegrouping(false)}
          onSave={async (sides, sideNames) => {
            const next = await write(
              (version) => regroupMatch(league.id, id, version, sides, sideNames),
              'No se pudieron cambiar los equipos',
            );
            if (next) setRegrouping(false);
          }}
        />
      )}
      {/* Detrás de «Cambiar equipos» sigue montada: cancelar no pierde lo escrito. Con lados nuevos, empieza otra. */}
      <section className="paper-panel album-sheet poker-panel" hidden={regrouping}>
        <MatchSheet
          key={sidesKey}
          match={current}
          names={names}
          actions={actions}
          onUnsaved={onUnsaved}
        />
      </section>
    </>
  );
}

/** Rehacer parejas antes de apuntar nada, o bandos también con el resultado puesto (en Hombres lobo, al acabar). */
function Regroup({
  match,
  names,
  busy,
  onCancel,
  onSave,
}: {
  match: BoardMatch;
  names: Map<number, string>;
  busy: boolean;
  onCancel: () => void;
  onSave: (sides: number[][], sideNames: string[]) => void;
}) {
  const players = match.sides.flatMap((side) => side.playerIds);
  const count = Math.max(2, match.sides.length);
  const [teamOf, setTeamOf] = useState<Record<number, number>>(() =>
    Object.fromEntries(
      match.sides.flatMap((side, index) => side.playerIds.map((id) => [id, index])),
    ),
  );
  // Con el resultado puesto, quién se lo lleva según el bando que se le va dando a cada uno.
  const winners = match.entries.length > 0 ? match.state.leaderSideIds : [];
  const wins = (id: number) =>
    winners.length === 1 && match.sides[teamOf[id] ?? 0]?.id === winners[0];
  const teams = Array.from({ length: count }, (_, index) => ({
    name: match.sides[index]?.name ?? '',
    ids: players.filter((id) => (teamOf[id] ?? 0) === index),
  })).filter((team) => team.ids.length > 0);

  return (
    <section className="paper-panel album-sheet tracker-section">
      <h2 className="tracker-heading">{match.rules.teams === 'FACTIONS' ? 'Bandos' : 'Equipos'}</h2>
      <ul className="board-team-list">
        {players.map((id) => (
          <li key={id}>
            <span>
              {names.get(id)}
              {wins(id) && <span className="poker-note"> · ganador</span>}
            </span>
            <div
              className="board-team-buttons"
              role="radiogroup"
              aria-label={`Lado de ${names.get(id)}`}
            >
              {Array.from({ length: count }, (_, index) => (
                <button
                  key={index}
                  type="button"
                  role="radio"
                  aria-checked={(teamOf[id] ?? 0) === index}
                  tabIndex={(teamOf[id] ?? 0) === index ? 0 : -1}
                  onKeyDown={chooseWithArrows}
                  className={`board-team-btn team-${index}${(teamOf[id] ?? 0) === index ? ' is-on' : ''}`}
                  onClick={() => setTeamOf((current) => ({ ...current, [id]: index }))}
                >
                  {index + 1}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <div className="tracker-actions">
        <button
          type="button"
          className="glass-btn primary-btn"
          // Con el resultado puesto, cada bando conserva el suyo: ninguno puede quedarse vacío.
          disabled={busy || teams.length < (match.entries.length > 0 ? count : 2)}
          onClick={() =>
            onSave(
              teams.map((team) => team.ids),
              teams.map((team) => team.name),
            )
          }
        >
          Guardar
        </button>
        <button type="button" className="glass-btn" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </section>
  );
}
