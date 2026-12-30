import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import PaperLoading from '../components/PaperLoading';
import LeagueUnavailable from '../components/LeagueUnavailable';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import BoardFelt from '../components/board/BoardFelt';
import BoardMesaTabs from '../components/board/BoardMesaTabs';
import { boardMatchLink, boardNew, boardTournamentLink } from '../components/board/boardRoutes';
import { openOnTable } from '../components/board/openOnTable';
import NewTournament from '../components/board/NewTournament';
import TournamentView from '../components/board/TournamentView';
import LeagueAfter from '../components/board/LeagueAfter';
import MatchSheet from '../components/board/MatchSheet';
import { keptForms } from '../components/board/sheet/keptForms';
import type { SheetActions } from '../components/board/sheet/sheetTypes';
import { chooseWithArrows } from '../components/board/radioKeys';
import NewMatch from '../components/board/NewMatch';
import PlayKind from '../components/board/PlayKind';
import { matchCard } from '../components/board/boardCards';
import { formatDay, isSingleShot, nameMap, sideName } from '../components/board/boardFormat';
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

/**
 * La Mesa, como la del póker: abre lo que está en juego y, con varias cosas abiertas, una pestaña para
 * cada una. Sin nada en juego, empezar una partida o un torneo.
 */
export default function BoardMatchPage({ leagueId }: { leagueId: string }) {
  const board = useBoardLeague(leagueId);
  const [params] = useSearchParams();
  const { league, query } = board;

  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <LeagueUnavailable error={query.error} onRetry={() => query.refetch()} />;

  const matchId = params.get('m');
  const cup = params.get('torneo');
  const open = openOnTable(league);
  if (!matchId && !cup && !params.has('nueva') && open.length > 0) {
    const [kind, id] = open[0].id.split('-');
    return (
      <Navigate
        to={kind === 'm' ? boardMatchLink(Number(id)) : boardTournamentLink(Number(id))}
        replace
      />
    );
  }
  // Una partida de un torneo está en la pestaña de su torneo.
  const inCup = league.playing.find(
    (match) => String(match.id) === matchId && match.tournamentRound !== null,
  );
  const tab = matchId
    ? inCup
      ? open.find(({ id }) => id.startsWith('t-'))?.id
      : `m-${matchId}`
    : cup && cup !== 'nuevo'
      ? `t-${cup}`
      : 'nueva';

  return (
    <BoardPeople league={league}>
      <section className="poker board board-play">
        <h1 className="sr-only">Mesa</h1>
        {/* Lo ya terminado se mira solo: las pestañas son de lo que está en la mesa. */}
        {(tab === 'nueva' || open.some(({ id }) => id === tab)) && (
          <BoardMesaTabs league={league} current={tab} />
        )}
        {matchId ? (
          <SheetView key={matchId} board={board} matchId={matchId} />
        ) : cup && cup !== 'nuevo' ? (
          <TournamentView key={cup} board={board} league={league} nightId={cup} />
        ) : (
          <section className="paper-panel album-sheet poker-panel board-setup">
            <h2>{cup ? 'Nuevo torneo' : 'Nueva partida'}</h2>
            <PlayKind current={cup ? 'tournament' : 'match'} />
            {cup ? (
              <NewTournament key={league.id} board={board} league={league} />
            ) : (
              <NewMatch key={league.id} board={board} league={league} />
            )}
          </section>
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

  // La clave del apunte que ha fallado y la de la revancha: repetir lo mismo tras perderse la respuesta no lo duplica.
  const failedAdd = useRef<{ content: string; id: string } | null>(null);
  // Los apuntes propios que van en fila: cuántos hay delante, cuántos tenía la hoja tras el último que entró y la
  // tanda, que cambia al fallar uno para que los que esperaban detrás no se manden.
  const line = useRef({ ahead: 0, count: 0, batch: {} });
  const [adding, setAdding] = useState(0);
  // Lo último que contestó el servidor a un cambio propio: una lectura más vieja no puede pisarlo.
  const answered = useRef<BoardMatch | null>(null);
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
  const ahead = current.sides.filter((side) => current.state.leaderSideIds.includes(side.id));
  const leader =
    current.entries.length > 0 && ahead.length === 1 ? sideName(ahead[0], names) : undefined;

  // La hoja tal como está ahora, no como estaba al pintar: toda escritura lleva su versión.
  const latestSheet = () => {
    const sheet =
      queryClient.getQueryData<BoardMatch>(queryKeys.boardMatch(board.id, matchId)) ?? current;
    return answered.current && answered.current.version > sheet.version ? answered.current : sheet;
  };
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
  const write = (
    action: (version: number) => Promise<BoardMatch>,
    failure: string,
    batch?: object,
    quiet = false,
  ) =>
    board.changeMatch(
      () =>
        enqueue(async () => {
          // Ha fallado la de delante: esta no sale. Si es una ronda, la hoja ya dice que falta.
          if (batch && line.current.batch !== batch) {
            if (quiet) return null;
            throw new ApiError(409, 'Lo siguiente tampoco se ha apuntado: revisa la hoja');
          }
          try {
            await sendFields();
            const next = await action(latestSheet().version);
            failedAdd.current = null;
            answered.current = next;
            return next;
          } catch (reason) {
            line.current.batch = {};
            throw reason;
          }
        }),
      failure,
    );

  const actions: SheetActions = {
    busy: board.busy || adding > 0,
    adding,
    kept,
    add: async (values, seen, sentId) => {
      // Con el apunte ya a la vista, repetirlo es otra mano y no un reintento.
      const { ahead, batch } = line.current;
      const content = JSON.stringify([current.entries.length + ahead, values]);
      const clientRequestId =
        sentId ?? (failedAdd.current?.content === content ? failedAdd.current.id : newRequestId());
      line.current.ahead += 1;
      setAdding((count) => count + 1);
      const added = await write(
        async (expectedVersion) => {
          const sheet = latestSheet();
          if (ahead > 0 && sheet.state.finished) {
            throw new ApiError(409, 'La partida ya estaba decidida: lo último no se ha apuntado');
          }
          // La ronda de otro puede haber llegado ya a esta hoja: con su versión, se sumaría dos veces.
          const expected = ahead > 0 ? line.current.count : seen;
          if (expected !== undefined && sheet.entries.length > expected) {
            throw new ApiError(409, 'Alguien ha apuntado a la vez: revisa la hoja');
          }
          try {
            const next = await addEntry(league.id, id, {
              clientRequestId,
              expectedVersion,
              values,
            });
            line.current.count = next.entries.length;
            return next;
          } catch (reason) {
            failedAdd.current = { content, id: clientRequestId };
            throw reason;
          }
        },
        'No se pudo apuntar',
        batch,
        !!sentId,
      );
      line.current.ahead -= 1;
      setAdding((count) => count - 1);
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
      if (next) navigate(boardMatchLink(next.id));
    },
    newGame: () => navigate(boardNew),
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
        navigate(boardMatchLink(id), { replace: true });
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
      {current.status === 'PLAYING' && (
        <BoardFelt
          game={current.gameName}
          heading={current.gameName}
          facts={[
            isSingleShot(current.sheet, current.rules)
              ? { label: 'Partida', value: current.number }
              : { label: 'Apuntes', value: current.entries.length },
            leader
              ? { label: 'Líder', value: leader, small: leader.length > 8 }
              : {
                  label: 'Jugadores',
                  value: current.sides.reduce((sum, side) => sum + side.playerIds.length, 0),
                },
          ]}
        >
          <p className="marker-ink poker-state">
            {current.tournamentRound ? `Ronda ${current.tournamentRound} del torneo` : 'En juego'}
          </p>
        </BoardFelt>
      )}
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
      <section
        className="paper-panel album-sheet poker-panel board-sheet-panel"
        hidden={regrouping}
      >
        {current.status === 'FINISHED' && (
          <>
            <header className="home-list-header">
              <h2>{current.gameName}</h2>
              {current.tournamentRound ? (
                <Link className="home-link-btn" to={boardTournamentLink(current.nightId)}>
                  Ver el torneo
                </Link>
              ) : (
                <Link className="home-link-btn" to="/historico">
                  Ver histórico
                </Link>
              )}
            </header>
            <p className="poker-note board-match-when">
              Partida {current.number}
              {current.playedOn && ` · ${formatDay(current.playedOn)}`}
              {current.tournamentRound ? ` · ronda ${current.tournamentRound}` : ''}
            </p>
          </>
        )}
        <MatchSheet
          key={sidesKey}
          match={current}
          names={names}
          actions={actions}
          onUnsaved={onUnsaved}
        />
      </section>
      {current.status === 'FINISHED' && <LeagueAfter leagueId={board.id} match={current} />}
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
