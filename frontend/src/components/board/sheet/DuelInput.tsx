import { Hash, Trophy } from 'lucide-react';
import { useState } from 'react';
import { foldText } from '../../../utils/text';
import { gameLook } from '../gameLook';
import PointsInput from './PointsInput';
import WinnerInput from './WinnerInput';
import { keptEntry } from './draft';
import type { EntryInputProps } from './sheetTypes';

/** Donde el resultado es un marcador (3-1) y no solo quién gana. */
const SCORED = new Set(['ball', 'mug']);
const SCORED_NAMES =
  /warhammer|age of sigmar|kill team|old world|blood bowl|x-wing|legion|crisis protocol|7 wonders duel/;

/** Un duelo a una partida: un toque en quien gana o en «Empate» y, si se quiere, el marcador. */
export default function DuelInput(props: EntryInputProps) {
  const { match, editing, closed } = props;
  const [scored, setScored] = useState(
    () =>
      SCORED.has(gameLook(match.gameName).drawing) ||
      SCORED_NAMES.test(foldText(match.gameName)) ||
      !!keptEntry(props) ||
      !!editing?.values.some((value) => value.points),
  );
  return (
    <>
      {scored ? <PointsInput {...props} /> : <WinnerInput {...props} />}
      {!closed && (
        <button
          type="button"
          className="board-tool"
          onClick={() => {
            props.actions.kept?.write('entry', null);
            props.onDraft?.(false);
            setScored(!scored);
          }}
        >
          {scored ? <Trophy size={18} aria-hidden="true" /> : <Hash size={18} aria-hidden="true" />}
          {scored ? 'Solo quién gana' : 'Poner marcador'}
        </button>
      )}
    </>
  );
}
