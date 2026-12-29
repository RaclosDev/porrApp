import { useCallback, useEffect, useReducer, useRef } from 'react';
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

/** Pregunta si se apunta de todos modos, con la última ronda ya en la hoja. */
export const confirmAnother = (match: BoardMatch) => {
  const next = (match.entries[match.entries.length - 1]?.number ?? 0) + 1;
  return confirmAction({
    title: takenText(match),
    message: `Esto se sumará como ${roundName(match)} ${next}.`,
    confirmLabel: `Apuntar ${roundName(match)} ${next}`,
    tone: 'neutral',
  });
};

interface Rounds {
  /** Las rondas de la hoja la última vez que se miró. */
  known: number;
  /** Las que había al empezar a escribir, contando las propias que han ido llegando. */
  since: number;
  /** Propias enviadas que aún no han aparecido, y las que ya. */
  awaiting: number;
  own: number;
  /** Veces que ha llegado una de otro. */
  foreign: number;
}

type Step =
  | { type: 'seen'; count: number; dirty: boolean }
  | { type: 'sent' }
  | { type: 'failed' }
  | { type: 'back'; offset: number }
  | { type: 'accepted' };

function step(rounds: Rounds, action: Step): Rounds {
  switch (action.type) {
    case 'seen': {
      const added = Math.max(0, action.count - rounds.known);
      const own = Math.min(added, rounds.awaiting);
      return {
        known: action.count,
        since: action.dirty ? rounds.since + own : action.count,
        awaiting: rounds.awaiting - own,
        own: rounds.own + own,
        foreign: rounds.foreign + (added > own ? 1 : 0),
      };
    }
    case 'sent':
      return { ...rounds, awaiting: rounds.awaiting + 1 };
    case 'failed':
      if (rounds.awaiting > 0) return { ...rounds, awaiting: rounds.awaiting - 1 };
      // La que ha aparecido mientras tanto, y se tomó por propia, era de otro.
      return {
        ...rounds,
        since: rounds.since - 1,
        own: rounds.own - 1,
        foreign: rounds.foreign + 1,
      };
    case 'back':
      return { ...rounds, since: rounds.own + action.offset };
    case 'accepted':
      return { ...rounds, since: rounds.known };
  }
}

/**
 * Dos móviles apuntan la misma ronda: si mientras se escribe (`dirty`) llega otra, o acaba de llegar y se
 * apunta de un toque, se pregunta antes de sumar lo mismo dos veces. Las propias no cuentan, aunque lleguen
 * con la siguiente ya empezada.
 */
export function useLateRound(props: EntryInputProps, dirty: boolean) {
  const { match, actions, editing } = props;
  const count = match.entries.length;
  const [rounds, dispatch] = useReducer(step, null, () => ({
    known: count,
    since: keptEntry(props)?.since ?? count,
    awaiting: 0,
    own: 0,
    foreign: 0,
  }));
  const { since, foreign } = rounds;
  if (count !== rounds.known || (!dirty && since !== count)) {
    dispatch({ type: 'seen', count, dirty });
  }
  // Con un envío en vuelo, la ronda que aparece puede ser la propia.
  const late = !editing && !actions.busy && dirty && count > since;

  const arrivedAt = useRef(0);
  useEffect(() => {
    if (foreign > 0) arrivedAt.current = Date.now();
  }, [foreign]);

  const track = useCallback(async (send: () => Promise<boolean>) => {
    dispatch({ type: 'sent' });
    const ok = await send();
    if (!ok) dispatch({ type: 'failed' });
    return ok;
  }, []);
  const { follow } = actions;
  useEffect(() => (editing ? undefined : follow(track)), [editing, follow, track]);

  return {
    late,
    /** La que toca apuntar, contando las propias que van de camino. */
    next: count + rounds.awaiting + 1,
    /** Si hay que preguntar antes de apuntar. */
    doubtful: (oneTap = false) =>
      late || (oneTap && !editing && Date.now() - arrivedAt.current < JUST_ARRIVED_MS),
    confirm: async () => {
      const sure = await confirmAnother(match);
      if (sure) {
        arrivedAt.current = 0;
        dispatch({ type: 'accepted' });
      }
      return sure;
    },
    /** Recuerda desde dónde se escribía; lo que devuelve lo repone si lo escrito vuelve a las casillas. */
    mark: () => {
      const offset = since - rounds.own;
      return () => dispatch({ type: 'back', offset });
    },
    /** Envía sabiendo que la ronda que aparezca es la propia, salvo que falle. */
    track,
  };
}
