import { useState } from 'react';
import type { PrizePlayer } from '../../../utils/prizes';
import { useUnsavedChanges } from '../../../utils/unsavedChanges';
import { UserAvatar } from '../../Avatar';
import { UNSAVED_PRIZES } from './prizeText';

interface Props {
  players: PrizePlayer[];
  playing: PrizePlayer[];
  title: string;
  saving: boolean;
  onCancel: () => void;
  /** Claves de quienes se ponen o se quitan, desde este pago en adelante. */
  onSave: (toggled: string[]) => void;
}

/** Quién pone dinero en un pago. Los siguientes empiezan con la misma lista. */
export default function PrizePlayersEditor({
  players,
  playing,
  title,
  saving,
  onCancel,
  onSave,
}: Props) {
  const [opened] = useState(() => new Set(playing.map((player) => player.key)));
  const [selected, setSelected] = useState(opened);
  const toggle = (key: string) =>
    setSelected((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  useUnsavedChanges(
    players.some(({ key }) => selected.has(key) !== opened.has(key)),
    UNSAVED_PRIZES,
  );

  return (
    <>
      <div className="prizes-nav">
        <h3 className="prizes-period">Quién juega · {title}</h3>
      </div>
      <ul className="prizes-balances">
        {players.map((player) => (
          <li key={player.key}>
            <label className="prizes-balance is-choice">
              <UserAvatar
                url={player.avatarUrl}
                userId={player.userId}
                name={player.name}
                size={32}
              />
              <span className="prizes-balance-name">{player.name}</span>
              <input
                type="checkbox"
                checked={selected.has(player.key)}
                onChange={() => toggle(player.key)}
              />
            </label>
          </li>
        ))}
      </ul>
      <div className="prizes-actions is-sticky">
        <button type="button" className="glass-btn" onClick={onCancel}>
          Cancelar
        </button>
        <button
          type="button"
          className="glass-btn primary-btn"
          disabled={saving || selected.size === 0}
          onClick={() =>
            onSave(
              players
                .map((player) => player.key)
                .filter((key) => selected.has(key) !== opened.has(key)),
            )
          }
        >
          Guardar ({selected.size})
        </button>
      </div>
    </>
  );
}
