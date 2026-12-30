import { Hash, Skull, Trophy } from 'lucide-react';
import { useState } from 'react';
import { foldText } from '../../../utils/text';
import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import { correctionTitle } from '../boardFormat';
import KeptDraft from './KeptDraft';
import SideFaces from './SideFaces';
import { keptEntry, useEntryDraft } from './draft';
import { notWhole, parseWhole, savedValue, sendEntry } from './entryValues';
import type { EntryInputProps } from './sheetTypes';

/** Donde lo que cuenta es hasta dónde se llega, la casilla sale puesta y con su nombre. */
const SCORES: [RegExp, string][] = [
  [/hanabi/, 'Puntos, de 0 a 25'],
  [/just one/, 'Aciertos, de 13'],
  [/the mind/, 'Nivel'],
  [/exit|escape room/, 'Minutos'],
];

/** Cooperativo: un toque en si el grupo ha ganado o perdido y, si se quiere, antes la puntuación. */
export default function CoopInput(props: EntryInputProps) {
  const { match, label, actions, editing, onDone, closed } = props;
  const side = match.sides[0];
  const saved = savedValue(editing, side.id);
  const [before] = useState(() => keptEntry(props)?.value as { points: string } | undefined);
  const [points, setPoints] = useState(() => (before ?? saved)?.points?.toString() ?? '');
  const scoreName = SCORES.find(([game]) => game.test(foldText(match.gameName)))?.[1];
  const [scoring, setScoring] = useState(points !== '' || !!scoreName);
  const [warned, setWarned] = useState(false);
  const total = parseWhole(points);
  const wrong = Number.isNaN(total);
  const values = (won: boolean) => [{ sideId: side.id, points: total, won, extras: null }];
  const draft = useEntryDraft(props, { points }, values(saved?.won === true));
  const clear = () => {
    setPoints('');
    setScoring(!!scoreName);
    draft.done();
  };
  const save = (won: boolean) => {
    setWarned(wrong);
    if (!wrong) void sendEntry(props, values(won), clear);
  };
  if (draft.hidden) return null;
  return (
    <section className="board-input" aria-label="Apuntar">
      <span className="board-coop-faces">
        <SideFaces side={side} size={44} />
        <span className="board-pad-name">{label(side)}</span>
      </span>
      <p className="board-round-title">
        {editing && (!closed || onDone) ? correctionTitle(match, editing) : '¿Cómo ha ido?'}
      </p>
      <div className="board-winner-grid">
        {[true, false].map((won) => (
          <button
            key={String(won)}
            type="button"
            aria-pressed={saved ? saved.won === won : undefined}
            className="glass-btn board-winner-btn"
            disabled={actions.busy || closed}
            onClick={(event) => {
              ignoreDoubleTap(event);
              save(won);
            }}
          >
            {won ? <Trophy size={34} aria-hidden="true" /> : <Skull size={34} aria-hidden="true" />}
            {won ? 'Hemos ganado' : 'Hemos perdido'}
          </button>
        ))}
      </div>
      {scoring ? (
        <span className="board-points-field board-coop-score">
          <input
            className="glass-input board-points-input"
            inputMode="numeric"
            aria-label={scoreName ?? 'Puntuación o nivel'}
            placeholder={scoreName ?? 'Puntuación o nivel'}
            value={points}
            readOnly={closed}
            aria-invalid={(warned && wrong) || undefined}
            onChange={(event) => setPoints(event.target.value)}
          />
        </span>
      ) : (
        !closed && (
          <button type="button" className="board-tool" onClick={() => setScoring(true)}>
            <Hash size={18} aria-hidden="true" />
            Poner puntuación
          </button>
        )
      )}
      {warned && wrong && (
        <p className="poker-note board-unbalanced" role="alert">
          {notWhole(points)}
        </p>
      )}
      {draft.notice && <KeptDraft text={draft.notice} onClear={onDone ?? clear} />}
      {onDone && !closed && (
        <button type="button" className="glass-btn" onClick={onDone}>
          Cancelar
        </button>
      )}
    </section>
  );
}
