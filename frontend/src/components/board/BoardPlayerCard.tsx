import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import CardViewer from '../CardViewer';
import { RosterAvatar, RosterFaces, RosterProfileContext } from '../RosterFaces';
import {
  fetchPlayerProfile,
  fetchStandings,
  type BoardLeague,
} from '../../services/endpoints/board';
import { queryKeys } from '../../services/queryKeys';
import { pointsLabel } from './boardFormat';
import '../../styles/poker.css';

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
  const rank = index >= 0 ? index + 1 : null;
  const best = data?.games.find((game) => game.wins > 0);
  const inGame = gameId === null ? null : data?.games.find((game) => game.gameId === gameId);
  const nemesis = [...(data?.rivals ?? [])]
    .filter((rival) => rival.behind > rival.ahead)
    .sort((a, b) => b.behind - a.behind)[0];
  const victim = [...(data?.rivals ?? [])]
    .filter((rival) => rival.ahead > rival.behind)
    .sort((a, b) => b.ahead - a.ahead)[0];
  const stats = data
    ? [
        { label: 'Puntos', value: String(data.leaguePoints) },
        { label: 'Partidas', value: String(data.played) },
        { label: 'Victorias', value: String(data.wins) },
        { label: 'Gana', value: percent.format(data.played ? data.wins / data.played : 0) },
        {
          label: 'Racha',
          value: data.streak > 0 ? inARow(data.streak) : 'Sin racha',
        },
        { label: 'Mejor racha', value: data.bestStreak > 0 ? inARow(data.bestStreak) : '–' },
      ]
    : [];
  const recent = (data?.recent ?? [])
    .flatMap((match) => {
      const side = match.sides.find((item) => item.playerIds.includes(playerId));
      return side?.placement ? [{ id: match.id, game: match.gameName, place: side.placement }] : [];
    })
    .slice(0, RECENT);

  return (
    <CardViewer label={`Perfil de ${name}`} onClose={onClose}>
      <div className={`sticker player-card${rank === 1 ? ' sticker-featured' : ''}`}>
        {rank !== null && <span className="sticker-rank">{rank}.º</span>}
        <RosterAvatar playerId={playerId} name={name} size={112} photoOnly />
        <h2 className="poster-title player-card-name">{name}</h2>
        {data && data.played > 0 ? (
          <>
            <p className="marker-ink player-card-summary">
              {rank !== null ? `${rank}.º de la liga · ` : ''}
              {pointsLabel(data.leaguePoints)}
            </p>
            {inGame && (
              <p className="board-card-filter">
                En <strong>{inGame.name}</strong>: {inGame.played}{' '}
                {inGame.played === 1 ? 'partida' : 'partidas'}, {inGame.wins}{' '}
                {inGame.wins === 1 ? 'ganada' : 'ganadas'}. Abajo, sus números en todos los juegos.
              </p>
            )}
            <dl className="player-card-stats">
              {stats.map((stat) => (
                <div key={stat.label}>
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                </div>
              ))}
            </dl>
            {(best || nemesis || victim) && (
              <ul className="board-card-facts">
                {best && (
                  <li>
                    <span>Su juego</span>
                    <strong>{best.name}</strong>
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
              </ul>
            )}
            {recent.length > 0 && (
              <div className="player-card-recent">
                <p>Últimas partidas</p>
                <ol aria-label="Puestos en las últimas partidas, de la más reciente a la más antigua">
                  {recent.map((entry) => (
                    <li
                      key={entry.id}
                      className={entry.place <= 3 ? `is-podium-${entry.place}` : undefined}
                      title={entry.game}
                    >
                      {entry.place}.º
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        ) : (
          <p className="poker-note player-card-summary">
            {profile.isPending
              ? 'Cargando sus números…'
              : profile.isError
                ? 'No se han podido cargar sus números.'
                : 'Todavía no ha terminado ninguna partida.'}
          </p>
        )}
      </div>
    </CardViewer>
  );
}
