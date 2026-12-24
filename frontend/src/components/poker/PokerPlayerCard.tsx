import { useMemo, useState, type ReactNode } from 'react';
import PersonCard from '../PersonCard';
import type { PokerSession } from '../../services/endpoints/poker';
import HallBadge from './HallBadge';
import { RosterAvatar, RosterProfileContext } from '../RosterFaces';
import {
  euros,
  percent,
  pokerHallOfFame,
  pokerStandings,
  pokerTitlesOf,
  type PokerNames,
  shortDate,
  signedEuros,
} from './pokerFormat';

const placeFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const RECENT = 6;

/**
 * Da a toda la liga el perfil de cada jugador: un cromo en grande con sus números en esta liga,
 * calculados con los torneos cerrados (`sessions`, del más reciente al más antiguo).
 */
export function PokerProfiles({
  sessions,
  players,
  children,
}: {
  sessions: PokerSession[] | undefined;
  players?: PokerNames;
  children: ReactNode;
}) {
  const [player, setPlayer] = useState<{ playerId: number; name: string } | null>(null);
  return (
    <RosterProfileContext.Provider value={setPlayer}>
      {children}
      {player && (
        <PokerPlayerCard
          playerId={player.playerId}
          name={player.name}
          sessions={sessions}
          players={players}
          onClose={() => setPlayer(null)}
        />
      )}
    </RosterProfileContext.Provider>
  );
}

function PokerPlayerCard({
  playerId,
  name: calledAs,
  sessions,
  players,
  onClose,
}: {
  playerId: number;
  /** El de la lista donde se ha pulsado; en un torneo antiguo puede ser un apodo anterior. */
  name: string;
  sessions: PokerSession[] | undefined;
  players?: PokerNames;
  onClose: () => void;
}) {
  const { row, rank, recent, titles } = useMemo(() => {
    const standings = pokerStandings(sessions ?? [], players);
    const index = standings.findIndex((standing) => standing.playerId === playerId);
    const played = (sessions ?? []).flatMap((session) => {
      const result = session.results.find((entry) => entry.playerId === playerId);
      return result ? [{ id: session.id, date: session.date, place: result.place }] : [];
    });
    return {
      row: index >= 0 ? standings[index] : null,
      rank: index >= 0 ? standings[index].rank : null,
      recent: played.slice(0, RECENT),
      titles: pokerTitlesOf(pokerHallOfFame(sessions ?? []), playerId),
    };
  }, [sessions, players, playerId]);
  const name = row?.name ?? players?.find(({ id }) => id === playerId)?.name ?? calledAs;

  const net = row ? row.prizes - row.paid : 0;
  const stats = row
    ? [
        { label: 'Torneos', value: String(row.played) },
        { label: 'Victorias', value: String(row.wins) },
        { label: 'Podios', value: String(row.podiums) },
        { label: 'Puesto medio', value: placeFormat.format(row.places / row.played) },
        { label: 'En premios', value: percent(row.cashes / row.played) },
        { label: 'Premios', value: euros(row.prizes) },
        {
          label: 'Neto',
          value: signedEuros(net),
          tone: net > 0 ? 'is-up' : net < 0 ? 'is-down' : '',
        },
        {
          label: 'Mejor racha',
          value: `${row.bestStreak} ${row.bestStreak === 1 ? 'podio' : 'podios'}`,
        },
      ]
    : [];

  return (
    <PersonCard
      label={`Perfil de ${name}`}
      name={name}
      rank={rank}
      avatar={<RosterAvatar playerId={playerId} name={name} size={112} photoOnly />}
      stats={row ? stats : undefined}
      summary={
        row && (
          <>
            <p className="marker-ink player-card-summary">
              {rank}.º de la liga · {row.wins} {row.wins === 1 ? 'victoria' : 'victorias'}
            </p>
            {titles.length > 0 && (
              <ul className="hall-badges" aria-label="Títulos del Salón de la fama">
                {titles.map((title) => (
                  <li key={title.id} className="hall-badge">
                    <HallBadge id={title.id} size={30} />
                    {title.name}
                  </li>
                ))}
              </ul>
            )}
          </>
        )
      }
      recent={{
        title: 'Últimos torneos',
        label: 'Puestos en los últimos torneos, del más reciente al más antiguo',
        items: recent.map((entry) => ({
          key: entry.id,
          place: entry.place,
          podium: entry.place <= 3,
          title: shortDate(entry.date),
        })),
      }}
      empty={
        <p className="poker-note player-card-summary">
          {sessions ? 'Todavía no ha jugado ningún torneo cerrado.' : 'Cargando sus números…'}
        </p>
      }
      onClose={onClose}
    />
  );
}
