import { RosterAvatar } from '../RosterFaces';

/** Quien entra con su cuenta dice cuál de los apuntados a mano es, para quedarse con lo que ya ha jugado. */
export default function WhoAmI({
  free,
  mine,
  busy,
  note,
  onChoose,
}: {
  /** Los que no tienen cuenta. */
  free: { id: number; name: string }[];
  /** El que se creó al entrar: elegirlo es decir «Soy nuevo». */
  mine: number | null;
  busy: boolean;
  note: string;
  onChoose: (playerId: number) => void;
}) {
  if (free.length === 0) return null;
  return (
    <section className="paper-panel album-sheet poker-panel" aria-labelledby="who-am-i-title">
      <header className="home-list-header">
        <h2 id="who-am-i-title">¿Quién eres?</h2>
        {mine && (
          <button
            type="button"
            className="glass-btn create-league-small-btn"
            disabled={busy}
            onClick={() => onChoose(mine)}
          >
            Soy nuevo
          </button>
        )}
      </header>
      <p className="poker-note">{note}</p>
      <ul className="poker-faces board-going who-am-i">
        {free.map((player) => (
          <li key={player.id}>
            <button
              type="button"
              className="board-face-btn"
              disabled={busy}
              aria-label={`Soy ${player.name}`}
              onClick={() => onChoose(player.id)}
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
