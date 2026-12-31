import { useState } from 'react';
import { Moon, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import LeagueHero from '../components/league/LeagueHero';
import LeagueInviteDialog from '../components/league/LeagueInviteDialog';
import AnimatedNumber from '../components/AnimatedNumber';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import ParticipantsPill from '../components/league/ParticipantsPill';
import WhoAmI from '../components/league/WhoAmI';
import LeagueUnavailable from '../components/LeagueUnavailable';
import DateTile from '../components/board/DateTile';
import BoardFelt, { type WallFact } from '../components/board/BoardFelt';
import { boardNew, boardTable } from '../components/board/boardRoutes';
import { openOnTable } from '../components/board/openOnTable';
import { useEndNight } from '../components/board/useEndNight';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import BoardPlayersDialog from '../components/board/BoardPlayersDialog';
import PlanNight from '../components/board/PlanNight';
import { withoutNight } from '../components/board/boardOptimistic';
import { moveWithArrows } from '../components/board/radioKeys';
import ShownTotal from '../components/board/ShownTotal';
import {
  boardToday,
  formatDay,
  isSolo,
  leadersText,
  podiumSteps,
  pointsLabel,
  sideName,
  standingRanks,
} from '../components/board/boardFormat';
import { RosterAvatar, RosterName } from '../components/RosterFaces';
import RosterPodium from '../components/RosterPodium';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { useFlip } from '../hooks/useFlip';
import { confirmAction } from '../utils/confirmAction';
import { listUndoToast } from '../utils/listUndoToast';
import {
  answerNight,
  claimBoardPlayer,
  deleteNight,
  scheduleNight,
  type BoardAttendance,
  type BoardLeague,
  type BoardMatchSummary,
  type BoardNight,
  type BoardRules,
} from '../services/endpoints/board';
import { boardHistoryQuery, boardSeasonStandingsQuery } from '../services/leagueScreenQueries';
import { queryKeys } from '../services/queryKeys';

const ANSWERS: { value: BoardAttendance['answer']; label: string }[] = [
  { value: 'YES', label: 'Voy' },
  { value: 'MAYBE', label: 'Quizá' },
  { value: 'NO', label: 'No puedo' },
];

type Board = ReturnType<typeof useBoardLeague>;

/**
 * Inicio de una liga de juegos, con el mismo orden que el del póker: la mesa con lo que pasa ahora (o la
 * próxima quedada, con su «¿vienes?»), programar otra, la última noche y el podio de la temporada.
 */
export default function BoardTable({ leagueId }: { leagueId: string | null }) {
  const board = useBoardLeague(leagueId);
  const [showPlayers, setShowPlayers] = useState(false);
  const { league, query } = board;
  const standings = useQuery({
    ...boardSeasonStandingsQuery(board.id),
    enabled: board.id !== '',
  });
  const { night, end, goOn, sheet } = useEndNight(board);

  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <LeagueUnavailable error={query.error} onRetry={() => query.refetch()} />;

  const asked = night?.asked === true;
  const names = new Map(league.players.map((player) => [player.id, player.name]));
  const playing = league.playing;
  const open = openOnTable(league);
  // Con la mesa ocupada manda lo que se juega; si no, la quedada más cercana ocupa la mesa.
  const nights = [
    ...(league.tonight?.scheduled && league.tonight.matches.length === 0 ? [league.tonight] : []),
    ...league.upcoming,
  ];
  const next = playing.length === 0 && open.length === 0 && !night ? nights[0] : undefined;
  const rows = standings.data?.rows ?? [];
  const podium = podiumSteps(rows, standings.data?.mode ?? 'TOTAL');
  const ranks = standingRanks(rows, standings.data?.mode ?? 'TOTAL');
  const leaders = rows.filter((_, index) => ranks[index] === 1);
  // Si la clasificación ha fallado no se sabe: «Primeros pasos» en una liga con historial sería falso.
  const started =
    rows.length > 0 ||
    playing.length > 0 ||
    (league.tonight?.matches.length ?? 0) > 0 ||
    league.games.some((game) => game.played > 0) ||
    standings.isError;
  const first = leadersText(leaders.map((row) => row.name)) ?? league.leader?.name;
  const leader: WallFact = first
    ? { label: 'Líder', value: first, small: leaders.length > 1 }
    : { label: 'Jugadores', value: league.players.length };

  return (
    <BoardPeople league={league}>
      <section className="poker board-home">
        <LeagueHero fallbackName={league.name} inviteCode={league.joinCode}>
          <ParticipantsPill
            count={league.players.length}
            noun={['jugador', 'jugadores']}
            onOpen={() => setShowPlayers(true)}
          />
        </LeagueHero>

        {sheet}
        {showPlayers && (
          <BoardPlayersDialog league={league} onClose={() => setShowPlayers(false)} />
        )}

        <div className="home-dashboard-grid poker-home-grid">
          <div className="poker-next-column">
            {next ? (
              <NightFelt key={next.id} night={next} league={league} board={board} leader={leader} />
            ) : (
              <BoardFelt
                game={playing.length === 1 ? playing[0].gameName : undefined}
                heading={formatDay(league.tonight?.playedOn ?? boardToday())}
                facts={
                  started
                    ? [
                        playing.length > 1
                          ? { label: 'En juego', value: <AnimatedNumber value={playing.length} /> }
                          : {
                              label: 'Hoy',
                              value: <AnimatedNumber value={league.tonight?.matches.length ?? 0} />,
                            },
                        leader,
                      ]
                    : undefined
                }
              >
                <p className="marker-ink poker-state">
                  {asked
                    ? '¿Seguís jugando?'
                    : playing.length === 1
                      ? `${playing[0].gameName} en juego`
                      : playing.length > 1
                        ? `${playing.length} partidas en juego`
                        : open.length > 0
                          ? 'Torneo en marcha'
                          : 'La mesa está libre'}
                </p>
                <div className="poker-next-actions">
                  {asked ? (
                    <button type="button" className="glass-btn primary-btn" onClick={goOn}>
                      Seguimos
                    </button>
                  ) : (
                    <>
                      {open.length > 0 && (
                        <Link className="glass-btn primary-btn" to={boardTable}>
                          Ir a la mesa
                        </Link>
                      )}
                      <Link
                        className={open.length > 0 ? 'glass-btn' : 'glass-btn primary-btn'}
                        to={boardNew}
                      >
                        Nueva partida
                      </Link>
                    </>
                  )}
                  {night && (
                    <button
                      type="button"
                      className="glass-btn board-end-night"
                      disabled={board.busy}
                      onClick={end}
                    >
                      <Moon size={18} aria-hidden="true" />
                      Terminar la noche
                    </button>
                  )}
                </div>
                {playing.length === 1 ? (
                  <Scoreline
                    match={playing[0]}
                    names={names}
                    // El resumen de una partida no trae sus reglas: se miran en su juego.
                    rules={league.games.find((game) => game.id === playing[0].gameId)?.rules ?? {}}
                  />
                ) : (
                  <Faces
                    label="En la mesa"
                    names={names}
                    ids={[
                      ...new Set(
                        playing.flatMap((match) => match.sides.flatMap((side) => side.playerIds)),
                      ),
                    ]}
                  />
                )}
              </BoardFelt>
            )}
            <PlanNight board={board} league={league} />
          </div>

          <div className="poker-home-side">
            {league.canSayWho && (
              <WhoAmI
                free={league.players.filter((player) => !player.linked)}
                mine={league.myPlayerId}
                busy={board.busy}
                note="Elige tu jugador para verte en el ranking."
                onChoose={(playerId) =>
                  void board.change(
                    () => claimBoardPlayer(league.id, playerId),
                    playerId === league.myPlayerId ? 'No se pudo guardar' : 'No se pudo elegir',
                  )
                }
              />
            )}

            {nights
              .filter((night) => night !== next)
              .map((night) => (
                <NightCard key={night.id} night={night} league={league} board={board} />
              ))}

            {!started ? (
              <FirstSteps league={league} />
            ) : (
              <div className="home-dashboard-sidebar">
                <LastNight league={league} names={names} />
                <section className="paper-panel album-sheet poker-panel">
                  <header className="home-list-header">
                    <h2>Podio de la liga</h2>
                    {podium.length > 0 && (
                      <Link className="home-link-btn" to="/ranking">
                        Ver ranking
                      </Link>
                    )}
                  </header>
                  {podium.length > 0 ? (
                    <RosterPodium
                      label="Podio de la liga por puntos"
                      places={podium.map(({ place, tied, tied: [row] }) => ({
                        playerId: row.playerId,
                        place,
                        tied,
                        name: row.name,
                        value: `${pointsLabel(row.leaguePoints)} · ${row.wins} ${row.wins === 1 ? 'victoria' : 'victorias'}`,
                      }))}
                    />
                  ) : standings.isError ? (
                    <LoadError
                      message="No se pudo cargar la clasificación."
                      onRetry={standings.refetch}
                    />
                  ) : (
                    <p className="poker-note">
                      El podio se estrenará con la primera partida entre dos o más.
                    </p>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      </section>
    </BoardPeople>
  );
}

/** Caras con su nombre sobre el tapete, como los apuntados del póker. */
function Faces({
  ids,
  names,
  label,
}: {
  ids: number[];
  names: Map<number, string>;
  label: string;
}) {
  if (ids.length === 0) return null;
  return (
    <ul className="poker-faces" aria-label={label}>
      {ids.map((id) => (
        <li key={id}>
          <RosterAvatar playerId={id} name={names.get(id) ?? '?'} size={40} zoomable />
          <RosterName playerId={id} name={names.get(id) ?? '?'} />
        </li>
      ))}
    </ul>
  );
}

/** Las caras de una partida con lo que lleva cada lado, de quien va primero al último. */
function Scoreline({
  match,
  names,
  rules,
}: {
  match: BoardMatchSummary;
  names: Map<number, string>;
  rules: BoardRules;
}) {
  const sides = [...match.sides].sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99));
  // En el orden de caída no hay tanteo: se ve quién sigue en la hoja.
  // Cuando alguien adelanta a otro, su fila se desliza a su nuevo sitio.
  const listRef = useFlip<HTMLUListElement>(sides.map((side) => side.id).join(','));
  const counts = match.sheet !== 'WINNER' && match.sheet !== 'COOP' && rules.mode !== 'ELIMINATION';
  return (
    <ul ref={listRef} className="board-scoreline" aria-label={`Marcador de ${match.gameName}`}>
      {sides.map((side) => (
        <li key={side.id} data-flip-key={side.id}>
          <span className="board-scoreline-faces">
            {side.playerIds.map((id) => (
              <RosterAvatar key={id} playerId={id} name={names.get(id) ?? '?'} size={36} />
            ))}
          </span>
          <span className="board-scoreline-name">{sideName(side, names)}</span>
          {counts && (
            <strong>
              <ShownTotal rules={rules} total={side.total} />
            </strong>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Puntos y victorias de lo terminado hoy; la noche en curso aún no está en el histórico guardado. */
function tonightScores(matches: BoardMatchSummary[], names: Map<number, string>) {
  const scores = new Map<number, { leaguePoints: number; wins: number }>();
  for (const match of matches) {
    // En solitario no se suma nada; las antiguas que dieron puntos sí cuentan, como en el histórico.
    if (match.status !== 'FINISHED' || (isSolo(match) && !match.sides[0].leaguePoints)) continue;
    for (const side of match.sides) {
      for (const id of side.playerIds) {
        const score = scores.get(id) ?? { leaguePoints: 0, wins: 0 };
        score.leaguePoints += side.leaguePoints ?? 0;
        if (side.placement === 1) score.wins += 1;
        scores.set(id, score);
      }
    }
  }
  return [...scores]
    .filter(([id]) => names.has(id))
    .map(([playerId, score]) => ({ playerId, name: names.get(playerId)!, ...score }))
    .sort((a, b) => b.leaguePoints - a.leaguePoints);
}

/** La última noche jugada, como el último torneo del póker: quién la ganó, qué día y cuánto se jugó. */
function LastNight({ league, names }: { league: BoardLeague; names: Map<number, string> }) {
  const history = useInfiniteQuery(boardHistoryQuery(String(league.id)));
  const today = tonightScores(league.tonight?.matches ?? [], names);
  const past = history.data?.pages[0]?.nights.find(
    (night) => night.id !== league.tonight?.id && night.scores.length > 0,
  );
  const live = today.length > 0;
  const over = !live || league.tonight!.closed === true;
  const night = live ? league.tonight! : past;
  if (!night) return null;
  const scores = live ? today : past!.scores;
  const best = scores[0];
  const winners =
    best.leaguePoints > 0 ? scores.filter((score) => score.leaguePoints === best.leaguePoints) : [];
  const played = night.matches.filter((match) => match.status === 'FINISHED').length;
  return (
    <section className="paper-panel album-sheet poker-panel">
      <header className="home-list-header">
        <h2>{over ? 'Última noche' : 'Esta noche'}</h2>
        <Link className="home-link-btn" to="/historico">
          Ver histórico
        </Link>
      </header>
      <div className="poker-champion">
        {winners.length > 0 && (
          <span className="poker-champion-faces">
            {winners.map((winner) => (
              <RosterAvatar
                key={winner.playerId}
                playerId={winner.playerId}
                name={winner.name}
                size={winners.length > 1 ? 48 : 64}
                zoomable
                named
              />
            ))}
          </span>
        )}
        <div>
          {winners.length > 0 && (
            <p className="poker-champion-name">
              {over
                ? winners.length > 1
                  ? 'Ganaron '
                  : 'Ganó '
                : winners.length > 1
                  ? 'Van ganando '
                  : 'Va ganando '}
              {winners.map((winner, index) => (
                <span key={winner.playerId}>
                  {index > 0 && (index === winners.length - 1 ? ' y ' : ', ')}
                  <RosterName playerId={winner.playerId} name={winner.name}>
                    <strong>{winner.name}</strong>
                  </RosterName>
                </span>
              ))}
            </p>
          )}
          <p className="poker-note first-letter:uppercase">{formatDay(night.playedOn)}</p>
          <p className="poker-note">
            {scores.length} {scores.length === 1 ? 'jugador' : 'jugadores'} · {played}{' '}
            {played === 1 ? 'partida' : 'partidas'}
          </p>
        </div>
      </div>
    </section>
  );
}

/** Lo que se puede hacer con una quedada: decir si se va y, quien la puso, quitarla. */
function useNight({ night, league, board }: NightProps) {
  const queryClient = useQueryClient();
  /** O1: la respuesta se ve al instante y vuelve a como estaba si el servidor no la guarda. */
  function answer(value: BoardAttendance['answer']) {
    const key = queryKeys.tracker(board.id);
    const previous = queryClient.getQueryData<BoardLeague>(key);
    const playerId = league.myPlayerId!;
    const withAnswer = (item: BoardNight): BoardNight =>
      item.id === night.id
        ? {
            ...item,
            attendance: [
              ...item.attendance.filter((row) => row.playerId !== playerId),
              { playerId, answer: value },
            ],
          }
        : item;
    if (previous) {
      queryClient.setQueryData<BoardLeague>(key, {
        ...previous,
        tonight: previous.tonight && withAnswer(previous.tonight),
        upcoming: previous.upcoming.map(withAnswer),
      });
    }
    void board
      .change(() => answerNight(league.id, night.id, playerId, value), 'No se pudo guardar')
      .then((next) => {
        if (!next && previous) queryClient.setQueryData(key, previous);
      });
  }
  // Un torneo o una partida jugada no se pierden por quitar la quedada.
  const removable = night.canDelete !== false && !night.format && night.matches.length === 0;
  const remove = async () => {
    // Sin respuestas, programarla otra vez la deja igual: se deshace. Si las hay, se confirma antes.
    const restorable = night.attendance.length === 0;
    if (
      !restorable &&
      !(await confirmAction({
        title: '¿Quitar la quedada?',
        message: 'Se pierden las respuestas de quien ya ha contestado.',
        confirmLabel: 'Quitar',
      }))
    )
      return;
    const next = await board.changeOptimistic(
      () => deleteNight(league.id, night.id),
      'No se pudo quitar',
      (current) => withoutNight(current, night.id),
    );
    if (next && restorable) {
      listUndoToast(
        `Quedada «${night.title || formatDay(night.playedOn)}» quitada`,
        () =>
          board.change(
            () => scheduleNight(league.id, night.playedOn, night.title ?? ''),
            'No se pudo deshacer',
          ),
        `board-night-${night.id}`,
      );
    }
  };
  const mine = night.attendance.find((row) => row.playerId === league.myPlayerId)?.answer;
  const going = night.attendance.filter((row) => row.answer === 'YES');
  return { answer, remove, removable, mine, going: going.map((row) => row.playerId) };
}

interface NightProps {
  night: BoardNight;
  league: BoardLeague;
  board: Board;
}

/** «Voy», «Quizá» o «No puedo». */
function Answers({
  mine,
  busy,
  onAnswer,
}: {
  mine: BoardAttendance['answer'] | undefined;
  busy: boolean;
  onAnswer: (value: BoardAttendance['answer']) => void;
}) {
  return (
    <div className="board-answers" role="radiogroup" aria-label="¿Vienes?">
      {ANSWERS.map((item, index) => (
        <button
          key={item.value}
          type="button"
          role="radio"
          aria-checked={mine === item.value}
          tabIndex={mine === item.value || (!mine && index === 0) ? 0 : -1}
          onKeyDown={moveWithArrows}
          className={mine === item.value ? 'glass-btn primary-btn' : 'glass-btn'}
          disabled={busy}
          onClick={() => onAnswer(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** La próxima quedada en la mesa, como el próximo torneo del póker: cuándo, quién va y si vienes. */
function NightFelt({ leader, ...props }: NightProps & { leader: WallFact }) {
  const { night, league, board } = props;
  const { answer, remove, removable, mine, going } = useNight(props);
  const names = new Map(league.players.map((player) => [player.id, player.name]));
  return (
    <BoardFelt
      heading={
        <>
          <span className="sr-only">Próxima quedada:</span> {formatDay(night.playedOn)}
        </>
      }
      facts={[{ label: 'Confirmados', value: <AnimatedNumber value={going.length} /> }, leader]}
      corner={
        removable && (
          <button
            type="button"
            className="poker-corner-btn"
            aria-label="Quitar la quedada"
            title="Quitar la quedada"
            disabled={board.busy}
            onClick={() => void remove()}
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        )
      }
    >
      <p className="marker-ink poker-state">{night.title ?? 'Próxima quedada'}</p>
      {league.myPlayerId && <Answers mine={mine} busy={board.busy} onAnswer={answer} />}
      <div className="poker-next-actions">
        <Link className="glass-btn primary-btn" to={boardNew}>
          Nueva partida
        </Link>
      </div>
      <Faces label="Van" ids={going} names={names} />
    </BoardFelt>
  );
}

/** Las demás quedadas programadas, cada una en su tarjeta. */
function NightCard(props: NightProps) {
  const { night, league, board } = props;
  const { answer, remove, removable, mine, going } = useNight(props);
  const names = new Map(league.players.map((player) => [player.id, player.name]));
  return (
    <section
      className="paper-panel album-sheet poker-panel"
      aria-label={`Quedada del ${formatDay(night.playedOn)}`}
    >
      <header className="board-night-head">
        <DateTile day={night.playedOn} />
        <div>
          <h2>{night.title ?? 'Quedada'}</h2>
          <p className="poker-note first-letter:uppercase">{formatDay(night.playedOn)}</p>
        </div>
        {removable && (
          <button
            type="button"
            className="glass-btn poker-history-icon-btn"
            aria-label="Quitar la quedada"
            title="Quitar la quedada"
            disabled={board.busy}
            onClick={() => void remove()}
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        )}
      </header>
      {going.length === 0 ? (
        <p className="poker-note">Nadie ha dicho que va todavía.</p>
      ) : (
        <Faces label="Van" ids={going} names={names} />
      )}
      {league.myPlayerId && <Answers mine={mine} busy={board.busy} onAnswer={answer} />}
    </section>
  );
}

/** Hasta terminar la primera partida, en vez de tarjetas vacías: qué falta para estrenar la liga. */
function FirstSteps({ league }: { league: BoardLeague }) {
  const [inviting, setInviting] = useState(false);
  const steps = [
    {
      done: league.players.length > 1,
      title: 'Invita a la gente',
      text: 'Con el QR, el código o el enlace.',
      action: (
        <button
          type="button"
          className="glass-btn"
          aria-haspopup="dialog"
          onClick={() => setInviting(true)}
        >
          Invitar
        </button>
      ),
    },
    {
      done: league.games.length > 0,
      title: 'Elige a qué jugáis',
      text: 'Más de 160 preparados, o el vuestro.',
      action: (
        <Link className="glass-btn" to={boardNew}>
          Elegir
        </Link>
      ),
    },
    {
      done: false,
      title: 'Jugad la primera partida',
      text: 'El ranking se llena solo.',
      action: null,
    },
  ];
  return (
    <section className="paper-panel album-sheet poker-panel">
      <header className="home-list-header">
        <h2>Primeros pasos</h2>
      </header>
      <ol className="poker-todo">
        {steps.map((step, index) => (
          <li key={step.title} className={step.done ? 'is-done' : undefined}>
            <span className="poker-todo-mark" aria-hidden="true">
              {step.done ? '✓' : index + 1}
            </span>
            <div className="poker-todo-text">
              <p className="poker-todo-title">
                {step.title}
                {step.done && <span className="sr-only"> (hecho)</span>}
              </p>
              {!step.done && <p className="poker-note">{step.text}</p>}
            </div>
            {!step.done && step.action}
          </li>
        ))}
      </ol>
      {inviting && league.joinCode && (
        <LeagueInviteDialog
          name={league.name}
          joinCode={league.joinCode}
          onClose={() => setInviting(false)}
        />
      )}
    </section>
  );
}
