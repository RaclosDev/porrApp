import type { ReactNode } from 'react';
import toast from 'react-hot-toast';
import type { PokerAction, PokerExtra, PokerSession } from '../../../services/endpoints/poker';
import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import { undoToast } from '../../../utils/undoToast';
import { BagIcon, BulletIcon, SkullIcon } from '../PokerBadges';
import { buyOpen } from './liveTable';
import type { LiveClock, LiveEntry, SendCommand } from './liveTypes';

/** Lo que se puede deshacer al momento en la mesa y la orden que lo revierte. «Corregir» queda aparte. */
const UNDOABLE: Partial<
  Record<PokerAction, { message: (name: string) => string; command: PokerAction }>
> = {
  ELIMINATE: { message: (name) => `Eliminación de ${name}`, command: 'UNDO_ELIMINATION' },
  REBUY: { message: (name) => `Recompra de ${name}`, command: 'UNDO_REBUY' },
  ADD_ON: { message: (name) => `Add-on de ${name}`, command: 'UNDO_ADD_ON' },
};

/** Aviso de la última marca: el siguiente lo quita para no amontonarse; en la fila se sigue pudiendo deshacer. */
let lastUndo: string | null = null;

const atLimit = (extra: PokerExtra, used: number) => extra.limit !== null && used >= extra.limit;

interface Props {
  entry: LiveEntry;
  session: PokerSession;
  clock: LiveClock | null | undefined;
  busy: boolean;
  /** Solo los iconos. */
  compact?: boolean;
  onCommand: SendCommand;
  /** Se ha tocado una acción: el panel del jugador se cierra solo. */
  onActed: () => void;
}

/** Recompra, add-on y eliminar (o quitar la eliminación) de un jugador. */
export default function PlayerActions({
  entry,
  session,
  clock,
  busy,
  compact = false,
  onCommand,
  onActed,
}: Props) {
  const { levels, rebuy, addOn } = session.settings;
  const out = session.eliminations.includes(entry.playerId);
  const button = (
    action: PokerAction,
    label: string,
    text: string,
    icon: ReactNode,
    className = 'glass-btn',
    // Con el máximo ya gastado el botón se queda en su sitio, apagado, para que no baile la fila.
    spent?: string,
  ) => (
    <button
      type="button"
      className={[className, compact && 'poker-icon-btn', spent && 'is-spent']
        .filter(Boolean)
        .join(' ')}
      disabled={busy || Boolean(spent)}
      aria-label={label}
      title={spent ?? label}
      onClick={(event) => {
        ignoreDoubleTap(event);
        // Hecha la acción, el panel del jugador se cierra solo.
        onActed();
        void onCommand(action, entry.playerId).then((saved) => {
          // Hecho al momento; el aviso deja deshacerlo con la orden contraria (T13).
          const undo = UNDOABLE[action];
          if (saved && undo) {
            const id = `${undo.command}-${entry.playerId}`;
            if (lastUndo && lastUndo !== id) toast.dismiss(lastUndo);
            lastUndo = id;
            // Cómo quedó con la marca: si alguien lo ha cambiado desde entonces, ya no hay qué deshacer.
            const seen = {
              rebuys: entry.rebuys + Number(action === 'REBUY'),
              addOns: entry.addOns + Number(action === 'ADD_ON'),
              out: action === 'ELIMINATE',
            };
            undoToast(
              undo.message(entry.name),
              () => onCommand(undo.command, entry.playerId, { seen }),
              { id },
            );
          }
          // Deshecho desde su botón: el aviso que lo ofrecía ya no pinta nada.
          if (saved && !undo) toast.dismiss(`${action}-${entry.playerId}`);
        });
      }}
    >
      {icon}
      {!compact && text}
    </button>
  );
  return (
    <>
      {buyOpen(clock, levels, rebuy) &&
        button(
          'REBUY',
          `Recompra de ${entry.name}`,
          'Recompra',
          <BulletIcon />,
          undefined,
          atLimit(rebuy, entry.rebuys)
            ? `${entry.name} ya ha hecho todas sus recompras`
            : undefined,
        )}
      {!out &&
        buyOpen(clock, levels, addOn) &&
        button(
          'ADD_ON',
          `Add-on para ${entry.name}`,
          'Add-on',
          <BagIcon />,
          undefined,
          atLimit(addOn, entry.addOns) ? `${entry.name} ya ha hecho todos sus add-ons` : undefined,
        )}
      {out
        ? button(
            'UNDO_ELIMINATION',
            `Quitar la eliminación de ${entry.name}`,
            'Quitar eliminación',
            <span className="poker-undo-icon">↺</span>,
          )
        : button(
            'ELIMINATE',
            `Eliminar a ${entry.name}`,
            'Eliminar',
            <SkullIcon />,
            'glass-btn poker-out-btn',
          )}
    </>
  );
}
