import { useEffect, useRef, useState } from 'react';
import type { BoardMatch } from '../../../services/endpoints/board';
import { confirmAction } from '../../../utils/confirmAction';
import { keptEntry } from './draft';
import type { EntryInputProps } from './sheetTypes';

/** Lo que dura en la cabeza la ronda que se acaba de jugar: después, un toque ya es de otra. */
const JUST_ARRIVED_MS = 15_000;

export const roundName = (match: BoardMatch) =>
  match.sheet === 'SETS' ? 'mano' : match.sheet === 'VERSUS' ? 'partida' : 'ronda';

/** «La ronda 1 ya está apuntada»: la última de la hoja. */
export const takenText = (match: BoardMatch) =>
  `La ${roundName(match)} ${match.entries[match.entries.length - 1]?.number} ya está apuntada`;

/**
 * Dos móviles apuntan la misma ronda: si mientras se escribe (`dirty`) llega otra, o acaba de llegar y se
 * apunta de un toque, se pregunta antes de sumar lo mismo dos veces.
 */
export function useLateRound(props: EntryInputProps, dirty: boolean) {
  const { match, actions, editing } = props;
  const count = match.entries.length;
  // Las rondas que había al empezar a escribir.
  const [since, setSince] = useState(() => keptEntry(props)?.since ?? count);
  if (!dirty && since !== count) setSince(count);
  // Con un envío en vuelo, la ronda que aparece puede ser la propia.
  const late = !editing && !actions.busy && dirty && count > since;

  const known = useRef(count);
  const sending = useRef(false);
  const arrivedAt = useRef(0);
  useEffect(() => {
    if (count > known.current) {
      if (!sending.current) arrivedAt.current = Date.now();
      sending.current = false;
    }
    known.current = count;
  }, [count]);

  return {
    late,
    /** Si hay que preguntar antes de apuntar. */
    doubtful: (oneTap = false) =>
      late || (oneTap && !editing && Date.now() - arrivedAt.current < JUST_ARRIVED_MS),
    confirm: async () => {
      const next = (match.entries[count - 1]?.number ?? 0) + 1;
      const sure = await confirmAction({
        title: takenText(match),
        message: `Esto se sumará como ${roundName(match)} ${next}.`,
        confirmLabel: `Apuntar ${roundName(match)} ${next}`,
        tone: 'neutral',
      });
      if (sure) {
        arrivedAt.current = 0;
        setSince(count);
      }
      return sure;
    },
    /** Envía sabiendo que la ronda que aparezca es la propia, salvo que falle. */
    track: async (send: () => Promise<boolean>) => {
      sending.current = true;
      const ok = await send();
      if (!ok) {
        // La que ha aparecido mientras tanto era de otro.
        if (!sending.current) arrivedAt.current = Date.now();
        sending.current = false;
      }
      return ok;
    },
  };
}
