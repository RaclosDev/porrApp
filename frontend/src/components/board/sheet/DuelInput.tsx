import { useState } from 'react';
import { gameLook } from '../gameLook';
import PointsInput from './PointsInput';
import WinnerInput from './WinnerInput';
import { keptEntry } from './draft';
import type { EntryInputProps } from './sheetTypes';

/** Donde el resultado es un marcador (3-1) y no solo quién gana. */
const SCORED = new Set(['ball', 'mug']);

/** Un duelo a una partida: un toque en quien gana o en «Empate» y, si se quiere, el marcador. */
export default function DuelInput(props: EntryInputProps) {
  const { match, editing, closed } = props;
  const [scored, setScored] = useState(
    () =>
      SCORED.has(gameLook(match.gameName).drawing) ||
      !!keptEntry(props) ||
      !!editing?.values.some((value) => value.points),
  );
  return (
    <>
      {scored ? <PointsInput {...props} /> : <WinnerInput {...props} />}
      {!closed && (
        <button
          type="button"
          className="board-duel-switch"
          onClick={() => {
            props.actions.kept?.write('entry', null);
            props.onDraft?.(false);
            setScored(!scored);
          }}
        >
          {scored ? 'Solo quién gana' : 'Poner marcador'}
        </button>
      )}
    </>
  );
}
