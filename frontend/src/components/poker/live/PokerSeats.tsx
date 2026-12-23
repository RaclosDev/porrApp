import { createPortal } from 'react-dom';
import type { PokerSession } from '../../../services/endpoints/poker';
import { useBackToClose } from '../../../hooks/useBackToClose';
import { RosterAvatar } from '../../RosterFaces';
import { Purchases, SeatBadges } from '../PokerBadges';
import PlayerActions from './PlayerActions';
import type { LiveClock, SendCommand } from './liveTypes';

interface Props {
  session: PokerSession;
  clock: LiveClock | null | undefined;
  busy: boolean;
  lastWinnerIds: number[];
  selectedPlayerId: number | null;
  onSelect: (playerId: number | null) => void;
  onCommand: SendCommand;
}

/** Los asientos de la mesa; tocar uno abre sus acciones. */
export default function PokerSeats({
  session,
  clock,
  busy,
  lastWinnerIds,
  selectedPlayerId,
  onSelect,
  onCommand,
}: Props) {
  const selectedPlayer = session.entries.find((entry) => entry.playerId === selectedPlayerId);
  useBackToClose(() => onSelect(null), Boolean(selectedPlayer));
  return (
    <>
      <ul className="poker-seats" aria-label="Jugadores en la mesa">
        {session.entries.map((entry) => (
          <li
            key={entry.playerId}
            className={session.eliminations.includes(entry.playerId) ? 'is-out' : ''}
          >
            <button
              type="button"
              className="poker-seat-button"
              aria-label={`Acciones de ${entry.name}`}
              aria-expanded={selectedPlayerId === entry.playerId}
              aria-controls="poker-seat-actions"
              disabled={busy}
              onClick={() => onSelect(selectedPlayerId === entry.playerId ? null : entry.playerId)}
            >
              <RosterAvatar playerId={entry.playerId} name={entry.name} size={44} />
            </button>
            <SeatBadges
              rebuys={entry.rebuys}
              addOns={entry.addOns}
              crowned={lastWinnerIds.includes(entry.playerId)}
            />
          </li>
        ))}
      </ul>
      {selectedPlayer &&
        // Fuera de la mesa: su escena aísla las capas y otros paneles (la música) lo taparían.
        createPortal(
          <section
            id="poker-seat-actions"
            className="poker poker-felt poker-empty poker-seat-actions"
            aria-label={`Acciones de ${selectedPlayer.name}`}
          >
            <div className="poker-player">
              <RosterAvatar
                playerId={selectedPlayer.playerId}
                name={selectedPlayer.name}
                size={44}
              />
              <div>
                <strong className="poster-title">{selectedPlayer.name}</strong>
                <Purchases rebuys={selectedPlayer.rebuys} addOns={selectedPlayer.addOns} />
              </div>
            </div>
            <div className="poker-actions">
              <PlayerActions
                entry={selectedPlayer}
                session={session}
                clock={clock}
                busy={busy}
                onCommand={onCommand}
                onActed={() => onSelect(null)}
              />
              <button type="button" className="glass-btn" onClick={() => onSelect(null)}>
                Cerrar
              </button>
            </div>
          </section>,
          document.body,
        )}
    </>
  );
}
