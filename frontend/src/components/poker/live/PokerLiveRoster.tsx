import type { PokerSession } from '../../../services/endpoints/poker';
import { useFlip } from '../../../hooks/useFlip';
import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import AnimatedNumber from '../../AnimatedNumber';
import { RosterAvatar } from '../../RosterFaces';
import { BagIcon, BulletIcon, Purchases, SkullIcon } from '../PokerBadges';
import PlayerActions from './PlayerActions';
import type { LiveClock, LiveEntry, SendCommand } from './liveTypes';

interface Props {
  session: PokerSession;
  clock: LiveClock | null | undefined;
  /** Los que siguen en la mesa. */
  active: LiveEntry[];
  /** Con un solo jugador en pie ya no hay acciones, solo correcciones. */
  decided: boolean;
  busy: boolean;
  onCommand: SendCommand;
  onActed: () => void;
}

/** Los jugadores: en mesa, eliminados por orden y lo que se puede corregir de cada uno. */
export default function PokerLiveRoster({
  session,
  clock,
  active,
  decided,
  busy,
  onCommand,
  onActed,
}: Props) {
  // Al eliminar a alguien (o quitarle la eliminación) su fila se desliza de «en mesa» a «eliminados».
  const rosterRef = useFlip<HTMLElement>(session.eliminations.join(','));
  const eliminated = new Set(session.eliminations);
  /** Los eliminados, del último en caer al primero, con el puesto en que acabaron. */
  const fallen = session.eliminations
    .map((id, index) => ({
      entry: session.entries.find((entry) => entry.playerId === id),
      place: session.entries.length - index,
    }))
    .filter((row): row is { entry: LiveEntry; place: number } => row.entry !== undefined)
    .reverse();
  const corrections = session.entries.filter(
    (entry) => entry.rebuys || entry.addOns || eliminated.has(entry.playerId),
  );
  const actionsOf = (entry: LiveEntry) => (
    <PlayerActions
      entry={entry}
      session={session}
      clock={clock}
      busy={busy}
      compact
      onCommand={onCommand}
      onActed={onActed}
    />
  );
  return (
    <section ref={rosterRef} className="paper-panel album-sheet poker-panel">
      <header className="poker-roster-head">
        <h2>Jugadores</h2>
        <p className="poker-roster-count">
          <span>
            <strong>
              <AnimatedNumber value={active.length} />
            </strong>{' '}
            en mesa
          </span>
          {fallen.length > 0 && (
            <span>
              <strong>
                <AnimatedNumber value={fallen.length} />
              </strong>{' '}
              fuera
            </span>
          )}
        </p>
      </header>
      <ul className="poker-roster">
        {active.map((entry) => (
          <li key={entry.playerId} data-flip-key={entry.playerId}>
            <RosterAvatar playerId={entry.playerId} name={entry.name} size={40} />
            <div className="poker-roster-name">
              <strong>{entry.name}</strong>
              {(entry.rebuys > 0 || entry.addOns > 0) && (
                <Purchases rebuys={entry.rebuys} addOns={entry.addOns} />
              )}
            </div>
            {!decided && <div className="poker-roster-actions">{actionsOf(entry)}</div>}
          </li>
        ))}
      </ul>
      {fallen.length > 0 && (
        <>
          <h3 className="poker-roster-subhead">Eliminados</h3>
          <ul className="poker-roster is-out">
            {fallen.map(({ entry, place }) => (
              <li key={entry.playerId} data-flip-key={entry.playerId}>
                <span className="poker-roster-place">{place}.º</span>
                <RosterAvatar playerId={entry.playerId} name={entry.name} size={32} />
                <div className="poker-roster-name">
                  <strong>{entry.name}</strong>
                  {(entry.rebuys > 0 || entry.addOns > 0) && (
                    <Purchases rebuys={entry.rebuys} addOns={entry.addOns} />
                  )}
                </div>
                {!decided && <div className="poker-roster-actions">{actionsOf(entry)}</div>}
              </li>
            ))}
          </ul>
        </>
      )}
      {corrections.length > 0 && (
        <details className="poker-details">
          <summary>Corregir</summary>
          <div className="poker-detail-content">
            <ul className="poker-active-list poker-corrections">
              {corrections.map((entry) => (
                <li key={entry.playerId}>
                  <span className="poker-player">
                    <RosterAvatar playerId={entry.playerId} name={entry.name} size={28} />
                    <strong>{entry.name}</strong>
                  </span>
                  <div className="poker-actions">
                    {entry.rebuys > 0 && (
                      <button
                        type="button"
                        className="glass-btn"
                        disabled={busy}
                        aria-label={`Quitar una recompra a ${entry.name} (${entry.rebuys})`}
                        onClick={(event) => {
                          ignoreDoubleTap(event);
                          void onCommand('UNDO_REBUY', entry.playerId);
                        }}
                      >
                        − <BulletIcon />×{entry.rebuys}
                      </button>
                    )}
                    {entry.addOns > 0 && (
                      <button
                        type="button"
                        className="glass-btn"
                        disabled={busy}
                        aria-label={`Quitar un add-on a ${entry.name} (${entry.addOns})`}
                        onClick={(event) => {
                          ignoreDoubleTap(event);
                          void onCommand('UNDO_ADD_ON', entry.playerId);
                        }}
                      >
                        − <BagIcon />×{entry.addOns}
                      </button>
                    )}
                    {eliminated.has(entry.playerId) && (
                      <button
                        type="button"
                        className="glass-btn"
                        disabled={busy}
                        aria-label={`Quitar la eliminación de ${entry.name}`}
                        onClick={() => void onCommand('UNDO_ELIMINATION', entry.playerId)}
                      >
                        − <SkullIcon />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
    </section>
  );
}
