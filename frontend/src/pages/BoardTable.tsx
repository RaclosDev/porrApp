import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PaperLoading from '../components/PaperLoading';
import TrackerUnavailable from '../components/tracker/TrackerUnavailable';
import '../styles/poker.css';
import PokerFreeTable from '../components/poker/PokerFreeTable';
import { formatDay, nameMap, sideName, winnerText } from '../components/board/boardFormat';
import { useBoardLeague } from '../hooks/useBoardLeague';
import {
  answerNight,
  claimBoardPlayer,
  type BoardAttendance,
  type BoardLeague,
  type BoardMatchSummary,
  type BoardNight,
} from '../services/endpoints/board';

const ANSWERS: { value: BoardAttendance['answer']; label: string }[] = [
  { value: 'YES', label: 'Voy' },
  { value: 'MAYBE', label: 'Quizá' },
  { value: 'NO', label: 'No puedo' },
];

/**
 * Mesa de una liga de juegos: lo que se está jugando, el botón de nueva partida, lo jugado esta noche,
 * las quedadas programadas con su «¿vienes?» y el líder de la temporada.
 */
const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export default function BoardTable({ leagueId }: { leagueId: string | null }) {
  const board = useBoardLeague(leagueId);
  const navigate = useNavigate();
  const { league, query } = board;
  const names = useMemo(() => nameMap(league?.players ?? []), [league?.players]);

  if (query.isPending) return <PaperLoading label="Cargando la liga" />;
  if (!league) return <TrackerUnavailable error={query.error} />;

  const finishedTonight = (league.tonight?.matches ?? []).filter(
    (match) => match.status === 'FINISHED',
  );
  const empty =
    league.games.length === 0 && league.playing.length === 0 && finishedTonight.length === 0;

  return (
    <section className="view-section active create-league tracker board">
      <header className="create-league-header tracker-head">
        <div>
          <h1 className="m-0 poster-title text-[1.8rem] text-[var(--text-main)]">{league.name}</h1>
          <p className="create-league-progress">Liga de juegos</p>
        </div>
      </header>

      <div className="poker board-hero">
        <PokerFreeTable
          className="poker-next-card"
          heading={formatDay(league.tonight?.playedOn ?? todayIso())}
          title={null}
          sides={[
            <dl key="played" className="poker-wall-metric">
              <dt>Partidas hoy</dt>
              <dd>{finishedTonight.length + league.playing.length}</dd>
            </dl>,
            <dl key="leader" className="poker-wall-metric">
              <dt>Lidera</dt>
              <dd className="board-hero-leader">{league.leader?.name ?? '–'}</dd>
            </dl>,
          ]}
        >
          <p className="marker-ink poker-state">
            {league.playing.length === 0
              ? 'La mesa está libre'
              : league.playing.length === 1
                ? 'Una partida en juego'
                : `${league.playing.length} partidas en juego`}
          </p>
          {empty && (
            <p className="poker-empty-text">
              Elige juego y quién juega, y a apuntar. No hace falta preparar nada antes.
            </p>
          )}
          <div className="poker-next-actions">
            <button
              type="button"
              className="glass-btn primary-btn"
              onClick={() => navigate('/partida')}
            >
              Nueva partida
            </button>
          </div>
        </PokerFreeTable>
      </div>

      {!league.myPlayerId && <WhoAmI league={league} board={board} />}

      {league.upcoming.map((night) => (
        <NightCard key={night.id} night={night} league={league} board={board} />
      ))}

      {league.tonight?.format && (
        <Link
          to={`/torneo?n=${league.tonight.id}`}
          className="paper-panel album-sheet tracker-section board-link-card"
        >
          <strong>Torneo de hoy</strong>
          <span>Ver emparejamientos y clasificación</span>
        </Link>
      )}

      {league.playing.length > 0 && (
        <section
          className="paper-panel album-sheet tracker-section"
          aria-labelledby="board-playing-title"
        >
          <h2 id="board-playing-title" className="tracker-heading">
            En juego
          </h2>
          <ul className="board-match-cards">
            {league.playing.map((match) => (
              <li key={match.id}>
                <MatchCard match={match} names={names} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {finishedTonight.length > 0 && (
        <section
          className="paper-panel album-sheet tracker-section"
          aria-labelledby="board-tonight-title"
        >
          <h2 id="board-tonight-title" className="tracker-heading">
            Esta noche
          </h2>
          <ul className="board-match-list">
            {finishedTonight.map((match) => (
              <li key={match.id}>
                <Link to={`/partida?m=${match.id}`}>
                  <strong>{match.gameName}</strong> · {winnerText(match, names)}
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/historico" className="create-league-link">
            Ver el resumen de la noche
          </Link>
        </section>
      )}

      <p className="tracker-note board-center">
        <Link to="/liga-juegos" className="create-league-link">
          Jugadores, juegos, invitar y quedadas
        </Link>
      </p>
    </section>
  );
}

function MatchCard({ match, names }: { match: BoardMatchSummary; names: Map<number, string> }) {
  const sides = [...match.sides].sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99));
  return (
    <Link to={`/partida?m=${match.id}`} className="board-match-card">
      <span className="board-match-card-title">
        {match.gameName}
        {match.tournamentRound ? ` · ronda ${match.tournamentRound}` : ''}
      </span>
      <span className="board-match-card-score">
        {sides.map((side) => `${sideName(side, names)} ${side.total}`).join(' · ')}
      </span>
      <span className="board-match-card-sub">
        {match.entries === 0 ? 'Sin apuntar aún' : `${match.entries} apuntes`}
        {match.playedOn ? ` · ${formatDay(match.playedOn)}` : ''}
      </span>
    </Link>
  );
}

type Board = ReturnType<typeof useBoardLeague>;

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
  const mine = night.attendance.find((row) => row.playerId === league.myPlayerId)?.answer;
  const going = night.attendance.filter((row) => row.answer === 'YES');
  const names = nameMap(league.players);
  return (
    <section
      className="paper-panel album-sheet tracker-section board-night"
      aria-label={`Quedada del ${formatDay(night.playedOn)}`}
    >
      <h2 className="tracker-heading">{night.title ?? 'Próxima quedada'}</h2>
      <p className="tracker-note first-letter:uppercase">{formatDay(night.playedOn)}</p>
      <p className="tracker-note">
        {going.length === 0
          ? 'Nadie ha dicho que va aún.'
          : `Van: ${going.map((row) => names.get(row.playerId)).join(', ')}`}
      </p>
      {league.myPlayerId && (
        <div className="board-chips" role="radiogroup" aria-label="¿Vienes?">
          {ANSWERS.map((answer) => (
            <button
              key={answer.value}
              type="button"
              role="radio"
              aria-checked={mine === answer.value}
              className={`board-chip${mine === answer.value ? ' is-on' : ''}`}
              disabled={board.busy}
              onClick={() =>
                void board.change(
                  () => answerNight(league.id, night.id, league.myPlayerId!, answer.value),
                  'No se pudo guardar',
                )
              }
            >
              {answer.label}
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
  if (free.length === 0) return null;
  return (
    <section className="paper-panel album-sheet tracker-section" aria-labelledby="board-who-title">
      <h2 id="board-who-title" className="tracker-heading">
        ¿Quién eres?
      </h2>
      <div className="board-chips">
        {free.map((player) => (
          <button
            key={player.id}
            type="button"
            className="board-chip"
            disabled={board.busy}
            onClick={() =>
              void board.change(() => claimBoardPlayer(league.id, player.id), 'No se pudo elegir')
            }
          >
            Soy {player.name}
          </button>
        ))}
      </div>
    </section>
  );
}
