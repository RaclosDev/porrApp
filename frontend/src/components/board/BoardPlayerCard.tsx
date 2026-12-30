import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import PersonCard from '../PersonCard';
import { RosterAvatar, RosterFaces, RosterProfileContext } from '../RosterFaces';
import {
  fetchPlayerProfile,
  fetchStandings,
  type BoardLeague,
} from '../../services/endpoints/board';
import { queryKeys } from '../../services/queryKeys';
import GameArt from './GameArt';
import { pointsLabel, standingRanks } from './boardFormat';
import { PALETTE } from './gameLook';
import '../../styles/poker.css';
import './boardExtras.css';

const RECENT = 6;
const inARow = (wins: number) => (wins === 1 ? '1 victoria' : `${wins} seguidas`);
const percent = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 0 });

/**
 * Da a toda la liga de juegos las caras de sus jugadores y el cromo de cada uno: cualquier avatar o
 * nombre lo abre, como en el póker.
 */
export function BoardPeople({
  league,
  children,
  gameId = null,
}: {
  league: BoardLeague;
  children: ReactNode;
  /** El ranking filtrado por un juego: la ficha dice también cómo va en ese juego. */
  gameId?: number | null;
}) {
  const [player, setPlayer] = useState<{ playerId: number; name: string } | null>(null);
  return (
    <RosterFaces players={league.players}>
      <RosterProfileContext.Provider value={setPlayer}>
        {children}
        {player && (
          <BoardPlayerCard
            leagueId={league.id}
            playerId={player.playerId}
            name={player.name}
            gameId={gameId}
            onOpen={setPlayer}
            onClose={() => setPlayer(null)}
          />
        )}
      </RosterProfileContext.Provider>
    </RosterFaces>
  );
}

function BoardPlayerCard({
  leagueId,
  playerId,
  name,
  gameId,
  onOpen,
  onClose,
}: {
  leagueId: number;
  playerId: number;
  name: string;
  gameId: number | null;
  onOpen: (player: { playerId: number; name: string }) => void;
  onClose: () => void;
}) {
  const profile = useQuery({
    queryKey: queryKeys.boardPlayer(leagueId, playerId),
    queryFn: () => fetchPlayerProfile(leagueId, playerId),
    retry: false,
  });
  // El puesto sale del ranking de la temporada, el mismo que enseña la pantalla de Ranking.
  const standings = useQuery({
    queryKey: queryKeys.boardStandings(leagueId, null, undefined),
    queryFn: () => fetchStandings(leagueId),
  });
  const data = profile.data;
  const index = standings.data?.rows?.findIndex((row) => row.playerId === playerId) ?? -1;
  const rank =
    standings.data && index >= 0
      ? standingRanks(standings.data.rows, standings.data.mode)[index]
      : null;
  // Con el puesto van los puntos con los que se tiene, los de la temporada; abajo, los de siempre.
  const season = rank === null ? undefined : standings.data?.rows[index].leaguePoints;
  const best = data?.games.find((game) => game.wins > 0);
  const inGame = gameId === null ? null : data?.games.find((game) => game.gameId === gameId);
  const nemesis = [...(data?.rivals ?? [])]
    .filter((rival) => rival.behind > rival.ahead)
    .sort((a, b) => b.behind - a.behind)[0];
  const victim = [...(data?.rivals ?? [])]
    .filter((rival) => rival.ahead > rival.behind)
    .sort((a, b) => b.ahead - a.ahead)[0];
  // Tres cifras en grande; las demás, en la lista de abajo.
  const stats = data
    ? [
        { label: 'Puntos', value: String(season ?? data.leaguePoints) },
        { label: 'Victorias', value: String(data.wins) },
        { label: 'Gana', value: percent.format(data.played ? data.wins / data.played : 0) },
      ]
    : [];
  const color = PALETTE[playerId % PALETTE.length];
  const recent = (data?.recent ?? [])
    .flatMap((match) => {
      const side = match.sides.find((item) => item.playerIds.includes(playerId));
      return side?.placement ? [{ id: match.id, game: match.gameName, place: side.placement }] : [];
    })
    .slice(0, RECENT);

  return (
    <PersonCard
      label={`Perfil de ${name}`}
      name={name}
      rank={rank}
      avatar={
        <span className="board-card-face" style={{ backgroundColor: color }}>
          <RosterAvatar playerId={playerId} name={name} size={112} photoOnly />
        </span>
      }
      stats={data && data.played > 0 ? stats : undefined}
      beforeStats={
        inGame &&
        inGame.played > 0 && (
          <p className="board-card-filter">
            En <strong>{inGame.name}</strong>: {inGame.played}{' '}
            {inGame.played === 1 ? 'partida' : 'partidas'}, {inGame.wins}{' '}
            {inGame.wins === 1 ? 'ganada' : 'ganadas'}. Abajo, sus números en todos los juegos.
          </p>
        )
      }
      afterStats={
        data && (
          <ul className="board-card-facts">
            {best && (
              <li>
                <span>Su juego</span>
                <strong className="board-card-game">
                  <GameArt name={best.name} size={28} /> {best.name}
                </strong>
                <small>
                  {best.wins} de {best.played} ganadas
                </small>
              </li>
            )}
            {nemesis && (
              <li>
                <span>Su némesis</span>
                <button
                  type="button"
                  className="player-link"
                  onClick={() => onOpen({ playerId: nemesis.playerId, name: nemesis.name })}
                >
                  <RosterAvatar playerId={nemesis.playerId} name={nemesis.name} size={24} />
                  <strong>{nemesis.name}</strong>
                </button>
                <small>
                  le gana {nemesis.behind} de {nemesis.together}
                </small>
              </li>
            )}
            {victim && (
              <li>
                <span>Su víctima</span>
                <button
                  type="button"
                  className="player-link"
                  onClick={() => onOpen({ playerId: victim.playerId, name: victim.name })}
                >
                  <RosterAvatar playerId={victim.playerId} name={victim.name} size={24} />
                  <strong>{victim.name}</strong>
                </button>
                <small>
                  le gana {victim.ahead} de {victim.together}
                </small>
              </li>
            )}
            <li>
              <span>Racha</span>
              <strong>{data.streak > 0 ? inARow(data.streak) : 'Sin racha'}</strong>
              <small>{data.bestStreak > 0 ? `la mejor, ${data.bestStreak}` : ''}</small>
            </li>
            <li>
              <span>Partidas</span>
              <strong>{data.played}</strong>
            </li>
            {season !== undefined && season !== data.leaguePoints && (
              <li>
                <span>En total</span>
                <strong>{pointsLabel(data.leaguePoints)}</strong>
              </li>
            )}
          </ul>
        )
      }
      recent={{
        title: 'Últimas partidas',
        label: 'Puestos en las últimas partidas, de la más reciente a la más antigua',
        items: recent.map((entry) => ({
          key: entry.id,
          place: entry.place,
          podium: entry.place <= 3,
          title: entry.game,
        })),
      }}
      empty={
        <p className="poker-note player-card-summary">
          {profile.isPending
            ? 'Cargando sus números…'
            : profile.isError
              ? 'No se han podido cargar sus números.'
              : data?.games.length
                ? 'Solo ha jugado en solitario.'
                : 'Todavía no ha terminado ninguna partida.'}
        </p>
      }
      onClose={onClose}
    />
  );
}
