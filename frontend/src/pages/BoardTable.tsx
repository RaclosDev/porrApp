import { useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import LeagueHero from '../components/league/LeagueHero';
import AnimatedNumber from '../components/AnimatedNumber';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import ParticipantsPill from '../components/league/ParticipantsPill';
import LeagueUnavailable from '../components/LeagueUnavailable';
import { BoardPeople } from '../components/board/BoardPlayerCard';
import BoardScene from '../components/board/BoardScene';
import ShownTotal from '../components/board/ShownTotal';
import {
  formatDay,
  isSolo,
  leadersText,
  podiumSteps,
  pointsLabel,
  sideName,
  signed,
  standingRanks,
  winnerText,
} from '../components/board/boardFormat';
import { RosterAvatar, RosterName } from '../components/RosterFaces';
import PokerFreeTable from '../components/poker/PokerFreeTable';
import RosterPodium from '../components/RosterPodium';
import { useBoardLeague } from '../hooks/useBoardLeague';
import { useFlip } from '../hooks/useFlip';
import { todayIso } from '../utils/format';
import {
  answerNight,
  canSayWho,
  claimBoardPlayer,
  type BoardAttendance,
  type BoardLeague,
  type BoardMatchSummary,
  type BoardNight,
  type BoardRules,
} from '../services/endpoints/board';
import { boardSeasonStandingsQuery } from '../services/leagueScreenQueries';
import { queryKeys } from '../services/queryKeys';
import { safeLocal } from '../services/safeStorage';

const ANSWERS: { value: BoardAttendance['answer']; label: string }[] = [
  { value: 'YES', label: 'Voy' },
  { value: 'MAYBE', label: 'Quizá' },
  { value: 'NO', label: 'No puedo' },
];

type Board = ReturnType<typeof useBoardLeague>;

/**
 * Mesa de una liga de juegos, con el mismo orden que el inicio del póker: la escena con lo que pasa
 * ahora y el botón de jugar, las quedadas con su «¿vienes?», lo jugado esta noche y el podio de la
 * temporada.
 */
export default function BoardTable({ leagueId }: { leagueId: string | null }) {
  const board = useBoardLeague(leagueId);
  const navigate = useNavigate();
  const { league, query } = board;
  const standings = useQuery({
    ...boardSeasonStandingsQuery(board.id),
    enabled: board.id !== '',
  });

  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <LeagueUnavailable error={query.error} onRetry={() => query.refetch()} />;

  const names = new Map(league.players.map((player) => [player.id, player.name]));
  const finishedTonight = (league.tonight?.matches ?? []).filter(
    (match) => match.status === 'FINISHED',
  );
  const playing = league.playing;
  const nights = [...(league.tonight?.scheduled ? [league.tonight] : []), ...league.upcoming];
  const tournaments = [
    ...(league.tonight?.format ? [{ nightId: league.tonight.id, title: 'Torneo de hoy' }] : []),
    ...(league.openTournaments ?? []).map((open) => ({
      nightId: open.nightId,
      title: `Torneo de ${open.gameName}`,
    })),
  ];
  // El resumen de una partida no trae sus reglas: se miran en su juego.
  const rulesOf = (match: BoardMatchSummary): BoardRules =>
    league.games.find((game) => game.id === match.gameId)?.rules ?? {};
  const rows = standings.data?.rows ?? [];
  const podium = podiumSteps(rows, standings.data?.mode ?? 'TOTAL');
  const ranks = standingRanks(rows, standings.data?.mode ?? 'TOTAL');
  const leaders = rows.filter((_, index) => ranks[index] === 1);
  // Si la clasificación ha fallado no se sabe: «Primeros pasos» en una liga con historial sería falso.
  const started =
    rows.length > 0 ||
    playing.length > 0 ||
    finishedTonight.length > 0 ||
    league.games.some((game) => game.played > 0) ||
    standings.isError;

  return (
    <BoardPeople league={league}>
      <section className="poker board-home">
        <LeagueHero fallbackName={league.name} inviteCode={league.joinCode}>
          <ParticipantsPill
            count={league.players.length}
            noun={['jugador', 'jugadores']}
            onOpen={() => navigate('/liga-juegos')}
          />
        </LeagueHero>

        <div className="home-dashboard-grid poker-home-grid">
          <div className="poker-next-column">
            <PokerFreeTable
              className="poker-next-card board-table-card"
              scene={<BoardScene className="poker-empty-crupier" />}
              heading={formatDay(league.tonight?.playedOn ?? todayIso())}
              title={null}
              sides={[
                <dl key="played" className="poker-wall-metric">
                  <dt>Partidas hoy</dt>
                  <dd>
                    <AnimatedNumber value={finishedTonight.length + playing.length} />
                  </dd>
                </dl>,
                <dl key="leader" className="poker-wall-metric">
                  <dt>Lidera la liga</dt>
                  <dd className={`board-wall-leader${leaders.length > 1 ? ' is-tied' : ''}`}>
                    {leadersText(leaders.map((row) => row.name)) ?? league.leader?.name ?? '–'}
                  </dd>
                </dl>,
              ]}
            >
              <p className="marker-ink poker-state">
                {playing.length === 0
                  ? 'La mesa está libre'
                  : playing.length === 1
                    ? `${playing[0].gameName} en juego`
                    : `${playing.length} partidas en juego`}
              </p>
              {playing.length === 1 && (
                <Scoreline match={playing[0]} names={names} rules={rulesOf(playing[0])} />
              )}
              {!started && (
                <p className="poker-empty-text">
                  Elige juego y quién juega, y a apuntar. No hace falta preparar nada antes.
                </p>
              )}
              <div className="poker-next-actions">
                {playing.length === 1 && (
                  <Link className="glass-btn primary-btn" to={`/partida?m=${playing[0].id}`}>
                    Seguir apuntando
                  </Link>
                )}
                <button
                  type="button"
                  className={playing.length === 1 ? 'glass-btn' : 'glass-btn primary-btn'}
                  onClick={() => navigate('/partida')}
                >
                  Nueva partida
                </button>
              </div>
            </PokerFreeTable>
          </div>

          <div className="poker-home-side">
            {canSayWho(league) && <WhoAmI league={league} board={board} />}

            {nights.map((night) => (
              <NightCard key={night.id} night={night} league={league} board={board} />
            ))}

            {tournaments.map((tournament) => (
              <section key={tournament.nightId} className="paper-panel album-sheet poker-panel">
                <header className="home-list-header">
                  <h2>{tournament.title}</h2>
                  <Link className="home-link-btn" to={`/torneo?n=${tournament.nightId}`}>
                    Ver el torneo
                  </Link>
                </header>
                <p className="poker-note">Emparejamientos de cada ronda y clasificación.</p>
              </section>
            ))}

            {playing.length > 1 && (
              <section className="paper-panel album-sheet poker-panel">
                <header className="home-list-header">
                  <h2>En juego</h2>
                </header>
                <ul className="board-live-list">
                  {playing.map((match) => (
                    <li key={match.id}>
                      <Link to={`/partida?m=${match.id}`} className="board-live">
                        <strong>{match.gameName}</strong>
                        <Scoreline match={match} names={names} rules={rulesOf(match)} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {!started ? (
              <FirstSteps league={league} />
            ) : (
              <div className="home-dashboard-sidebar">
                {finishedTonight.length > 0 && (
                  <Tonight league={league} matches={finishedTonight} names={names} />
                )}
                <section className="paper-panel album-sheet poker-panel">
                  <header className="home-list-header">
                    <h2>Podio de la temporada</h2>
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

/** Lo terminado hoy: quién ganó cada partida y quién ha sumado más puntos esta noche. */
function Tonight({
  league,
  matches,
  names,
}: {
  league: BoardLeague;
  matches: BoardMatchSummary[];
  names: Map<number, string>;
}) {
  const points = new Map<number, number>();
  for (const match of matches) {
    // En solitario no se suma nada; las antiguas que dieron puntos sí cuentan, como en el historial.
    if (isSolo(match) && !match.sides[0].leaguePoints) continue;
    for (const side of match.sides) {
      for (const id of side.playerIds) {
        points.set(id, (points.get(id) ?? 0) + (side.leaguePoints ?? 0));
      }
    }
  }
  const scores = [...points.entries()].filter(([id]) => names.has(id)).sort((a, b) => b[1] - a[1]);
  return (
    <section className="paper-panel album-sheet poker-panel">
      <header className="home-list-header">
        <h2>Esta noche</h2>
        <Link className="home-link-btn" to="/historico">
          Ver historial
        </Link>
      </header>
      <ul className="board-results">
        {matches.map((match) => {
          const winners =
            match.sheet === 'COOP'
              ? []
              : match.sides
                  .filter((side) => side.placement === 1)
                  .flatMap((side) => side.playerIds);
          return (
            <li key={match.id}>
              <Link to={`/partida?m=${match.id}`} className="board-result-row">
                <span className="poker-champion-faces">
                  {winners.slice(0, 3).map((id) => (
                    <RosterAvatar key={id} playerId={id} name={names.get(id) ?? '?'} size={36} />
                  ))}
                </span>
                <span>
                  <strong>{match.gameName}</strong>
                  <small>{winnerText(match, names)}</small>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {scores.length > 0 && (
        <ol className="board-night-points" aria-label={`Puntos de esta noche en ${league.name}`}>
          {scores.map(([id, total]) => (
            <li key={id}>
              <RosterAvatar playerId={id} name={names.get(id) ?? '?'} size={28} zoomable named />
              <RosterName playerId={id} name={names.get(id) ?? '?'} />
              <strong>
                <AnimatedNumber value={total} format={(n) => signed(Math.round(n * 100) / 100)} />
              </strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Las flechas pasan de una respuesta a otra; Espacio o Intro la manda. */
function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
  const next = /^Arrow(Right|Down)$/.test(event.key);
  if (!next && !/^Arrow(Left|Up)$/.test(event.key)) return;
  event.preventDefault();
  const { currentTarget: button } = event;
  const row = button.parentElement!;
  const target = next
    ? (button.nextElementSibling ?? row.firstElementChild)
    : (button.previousElementSibling ?? row.lastElementChild);
  (target as HTMLElement).focus();
}

/** Quedada programada: cada uno dice si viene, como en el póker. */
function NightCard({
  night,
  league,
  board,
}: {
  night: BoardNight;
  league: BoardLeague;
  board: Board;
}) {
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
  const mine = night.attendance.find((row) => row.playerId === league.myPlayerId)?.answer;
  const going = night.attendance.filter((row) => row.answer === 'YES');
  const names = new Map(league.players.map((player) => [player.id, player.name]));
  return (
    <section
      className="paper-panel album-sheet poker-panel"
      aria-label={`Quedada del ${formatDay(night.playedOn)}`}
    >
      <header className="home-list-header">
        <h2>
          {night.title ?? (night.id === league.tonight?.id ? 'Quedada de hoy' : 'Próxima quedada')}
        </h2>
      </header>
      <p className="poker-note first-letter:uppercase">{formatDay(night.playedOn)}</p>
      {going.length === 0 ? (
        <p className="poker-note">Nadie ha dicho que va todavía.</p>
      ) : (
        <ul className="poker-faces board-going" aria-label="Van">
          {going.map((row) => (
            <li key={row.playerId}>
              <RosterAvatar
                playerId={row.playerId}
                name={names.get(row.playerId) ?? '?'}
                size={44}
                zoomable
              />
              <span>{names.get(row.playerId)}</span>
            </li>
          ))}
        </ul>
      )}
      {league.myPlayerId && (
        <div className="board-answers" role="radiogroup" aria-label="¿Vienes?">
          {ANSWERS.map((item, index) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={mine === item.value}
              tabIndex={mine === item.value || (!mine && index === 0) ? 0 : -1}
              onKeyDown={moveFocus}
              className={mine === item.value ? 'glass-btn primary-btn' : 'glass-btn'}
              disabled={board.busy}
              onClick={() => answer(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** Quien entra con su cuenta dice cuál de los jugadores es, para verse en el ranking. */
function WhoAmI({ league, board }: { league: BoardLeague; board: Board }) {
  const free = league.players.filter((player) => !player.linked);
  const newKey = `board-new-player:${league.myPlayerId}`;
  const [isNew, setIsNew] = useState(() => safeLocal.getItem(newKey) === '1');
  if (free.length === 0 || (league.myPlayerId && isNew)) return null;
  return (
    <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-who-title">
      <header className="home-list-header">
        <h2 id="board-who-title">¿Quién eres?</h2>
        {league.myPlayerId && (
          <button
            type="button"
            className="glass-btn create-league-small-btn"
            onClick={() => {
              safeLocal.setItem(newKey, '1');
              setIsNew(true);
            }}
          >
            Soy nuevo
          </button>
        )}
      </header>
      <p className="poker-note">Elige tu jugador para verte en el ranking.</p>
      <ul className="poker-faces board-going">
        {free.map((player) => (
          <li key={player.id}>
            <button
              type="button"
              className="board-face-btn"
              disabled={board.busy}
              aria-label={`Soy ${player.name}`}
              onClick={() =>
                void board.change(() => claimBoardPlayer(league.id, player.id), 'No se pudo elegir')
              }
            >
              <RosterAvatar playerId={player.id} name={player.name} size={44} />
              <span>{player.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Hasta terminar la primera partida, en vez de tarjetas vacías: qué falta para estrenar la liga. */
function FirstSteps({ league }: { league: BoardLeague }) {
  const steps = [
    {
      done: league.players.length > 1,
      title: 'Apunta a la gente',
      text: 'Con el enlace o el QR, o añádelos tú por su nombre: no hace falta cuenta.',
      action: (
        <Link className="glass-btn" to="/liga-juegos">
          Invitar
        </Link>
      ),
    },
    {
      done: league.games.length > 0,
      title: 'Elige a qué jugáis',
      text: 'Hay más de 160 juegos preparados; si falta el vuestro, se crea en un momento.',
      action: (
        <Link className="glass-btn" to="/partida">
          Elegir
        </Link>
      ),
    },
    {
      done: false,
      title: 'Jugad la primera partida',
      text: 'El ranking, el historial y los cromos se llenan solos.',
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
              <p className="poker-note">{step.text}</p>
            </div>
            {!step.done && step.action}
          </li>
        ))}
      </ol>
    </section>
  );
}
