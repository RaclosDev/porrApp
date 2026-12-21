import type { KeyboardEvent } from 'react';
import { RosterAvatar, useRosterProfile } from '../../RosterFaces';
import { euros } from '../pokerFormat';
import type { LiveEntry } from './liveTypes';

interface Props {
  winner: LiveEntry;
  prizeCents: number;
  owner: boolean;
  busy: boolean;
  onClose: () => void;
}

/** El cromo de quien ha ganado, y el botón de cerrar el torneo. */
export default function PokerWinnerCard({ winner, prizeCents, owner, busy, onClose }: Props) {
  const openProfile = useRosterProfile();
  return (
    <div className="poker-winner">
      <div
        className={`sticker sticker-featured${openProfile ? ' sticker-zoomable' : ''}`}
        {...(openProfile && {
          role: 'button',
          tabIndex: 0,
          'aria-label': `Ver el perfil de ${winner.name}, ganador del torneo`,
          onClick: () => openProfile({ playerId: winner.playerId, name: winner.name }),
          onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
            if (event.target !== event.currentTarget) return;
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            openProfile({ playerId: winner.playerId, name: winner.name });
          },
        })}
      >
        <span className="sticker-rank">1.º</span>
        <RosterAvatar playerId={winner.playerId} name={winner.name} size={96} />
        <strong className="poster-title">{winner.name}</strong>
        <span className="marker-ink">
          {prizeCents > 0 ? `${euros(prizeCents)} de premio` : 'Primer puesto'}
        </span>
      </div>
      {owner && (
        <div className="poker-actions poker-clock-actions">
          <button type="button" className="glass-btn primary-btn" disabled={busy} onClick={onClose}>
            Cerrar torneo
          </button>
        </div>
      )}
    </div>
  );
}
