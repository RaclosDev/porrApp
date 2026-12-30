import { RosterAvatar } from '../RosterFaces';

const SHOWN = 3;

/** Quién ganó una partida de la lista: hasta tres caras y, si son más, cuántas faltan. */
export default function WinnerFaces({ ids, names }: { ids: number[]; names: Map<number, string> }) {
  return (
    <span className="poker-champion-faces board-winner-list">
      {ids.slice(0, SHOWN).map((id) => (
        <RosterAvatar key={id} playerId={id} name={names.get(id) ?? '?'} size={36} />
      ))}
      {ids.length > SHOWN && <small>+{ids.length - SHOWN}</small>}
    </span>
  );
}
