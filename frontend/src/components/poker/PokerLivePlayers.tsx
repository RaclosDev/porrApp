import { useState } from 'react';
import { ArrowLeftRight, Minus, Plus, X } from 'lucide-react';
import {
  pokerCommand,
  setPokerAttendance,
  type PokerLeagueData,
  type PokerSession,
  type PokerSettings,
} from '../../services/endpoints/poker';
import { useCloseWhen } from '../../hooks/useCloseWhen';
import { confirmAction } from '../../utils/confirmAction';
import PokerLateEntry from './PokerLateEntry';
import SheetDialog from '../SheetDialog';
import TrackerAddPlayer from '../tracker/TrackerAddPlayer';
import type { PokerEditCommand } from './PokerEditMode';
import { openSessions, withExtras } from './pokerOptimistic';
import { listUndoToast } from '../../utils/listUndoToast';
import { RosterAvatar } from '../RosterFaces';
import { euros, playerNote } from './pokerFormat';

interface Props {
  league: PokerLeagueData;
  session: PokerSession;
  busy: boolean;
  change: (request: () => Promise<PokerLeagueData>) => Promise<boolean>;
  /** Modo edición: contadores de recompras y add-ons y «Cambiar por…» en cada jugador. */
  editor?: boolean;
  edit?: PokerEditCommand;
}

/** Tope técnico de recompras y add-ons que se pueden fijar a mano. */
const MAX_EXTRAS = 99;

/** Jugadores de la mesa en juego: quien organiza sienta a quien llega y saca a quien se apuntó por error. */
export default function PokerLivePlayers({ league, session, busy, change, editor, edit }: Props) {
  const [swapping, setSwapping] = useState<{ playerId: number; name: string } | null>(null);
  const out = new Set(session.eliminations);
  // El último que sigue en juego no se puede quitar.
  const last = session.entries.length - out.size <= 1;

  async function remove(playerId: number, name: string, paidCents: number, restorable: boolean) {
    // Sin recompras, add-ons ni eliminación, volver a sentarlo deja la mesa como estaba: se hace al
    // momento y se puede deshacer (T13). Si no, se pierde algo que no vuelve y se sigue confirmando.
    if (!restorable) {
      const confirmed = await confirmAction({
        title: `¿Quitar a ${name} de la mesa?`,
        message: `Sale del torneo y su dinero (${euros(paidCents)}) deja de contar en el bote.`,
        confirmLabel: 'Quitar de la mesa',
      });
      if (!confirmed) return;
    }
    const amounts = session.settings.prizeAmounts;
    const tableOf = (data: PokerLeagueData) =>
      openSessions(data).find(({ id }) => id === session.id);
    /** El reparto al quedarse sin él: con menos bote, las cantidades fijas pueden haber dejado de caber. */
    let without: PokerSettings | undefined;
    const removed = await change(async () => {
      const data = await setPokerAttendance(league.id, session.id, false, playerId);
      without = tableOf(data)?.settings;
      return data;
    });
    if (removed && restorable) {
      listUndoToast(
        `${name} fuera de la mesa`,
        async () => {
          await change(async () => {
            const data = await setPokerAttendance(league.id, session.id, true, playerId);
            const back = tableOf(data);
            // Vuelven con él, salvo que alguien haya cambiado el reparto entre medias.
            const lost =
              amounts &&
              back &&
              !back.settings.prizeAmounts &&
              JSON.stringify(back.settings) === JSON.stringify(without);
            return lost
              ? pokerCommand(league.id, back, 'SET_PRIZES', undefined, { prizeAmounts: amounts })
              : data;
          });
        },
        `SIT-${playerId}`,
      );
    }
  }

  function setExtras(playerId: number, field: 'rebuys' | 'addOns', value: number) {
    const entry = session.entries.find((candidate) => candidate.playerId === playerId);
    if (!entry || !edit) return Promise.resolve(false);
    const next = { rebuys: entry.rebuys, addOns: entry.addOns, [field]: value };
    return edit(
      'SET_EXTRAS',
      playerId,
      next,
      withExtras(session.id, playerId, next.rebuys, next.addOns),
    );
  }

  const seated = new Set(session.entries.map((entry) => entry.playerId));
  const waiting = league.players.filter((player) => !seated.has(player.id));
  useCloseWhen(
    swapping !== null && !seated.has(swapping.playerId),
    `${swapping?.name} ya no está en la mesa`,
    () => setSwapping(null),
  );
  const swap = (extra: { newPlayerId?: number; guestName?: string }) =>
    swapping
      ? change(() =>
          pokerCommand(league.id, session, 'SWAP_PLAYER', swapping.playerId, extra),
        ).then((ok) => {
          if (ok) setSwapping(null);
          return ok;
        })
      : Promise.resolve(false);

  const { buyInCents, rebuy, addOn } = session.settings;
  return (
    <fieldset className="poker-live-players">
      <legend>Jugadores · {session.entries.length}</legend>
      <ul className="poker-late-list">
        {session.entries.map((entry, seat) => {
          const paid =
            buyInCents +
            (rebuy?.costCents ?? 0) * entry.rebuys +
            (addOn?.costCents ?? 0) * entry.addOns;
          return (
            // Por sitio: al cambiar a un jugador por otro, el foco vuelve a su botón.
            <li key={seat} className={editor ? 'is-editing' : undefined}>
              <RosterAvatar playerId={entry.playerId} name={entry.name} size={36} />
              <span>
                <span className="poker-late-name">{entry.name}</span>
                {out.has(entry.playerId) && <small>Eliminado</small>}
              </span>
              {editor && edit && (
                <button
                  type="button"
                  className="glass-btn poker-edit-swap"
                  aria-haspopup="dialog"
                  aria-label={`Cambiar a ${entry.name} por otro jugador`}
                  disabled={busy}
                  onClick={() => setSwapping({ playerId: entry.playerId, name: entry.name })}
                >
                  <ArrowLeftRight size={16} strokeWidth={2} aria-hidden="true" />
                  Cambiar
                </button>
              )}
              <button
                type="button"
                className="glass-btn poker-live-remove"
                aria-label={`Quitar a ${entry.name} de la mesa`}
                disabled={busy || (last && !out.has(entry.playerId))}
                onClick={() =>
                  void remove(
                    entry.playerId,
                    entry.name,
                    paid,
                    entry.rebuys === 0 && entry.addOns === 0 && !out.has(entry.playerId),
                  )
                }
              >
                <X size={16} strokeWidth={2.5} aria-hidden="true" />
              </button>
              {editor && edit && (
                <div className="poker-edit-extras">
                  {(
                    [
                      ['Recompras', 'rebuys', 'Una recompra', rebuy],
                      ['Add-ons', 'addOns', 'Un add-on', addOn],
                    ] as const
                  )
                    // Los que el torneo no tiene no se suman; si quedó alguno apuntado, se puede quitar.
                    .filter(([, field, , allowed]) => allowed || entry[field] > 0)
                    .map(([label, field, one, allowed]) => (
                      <div key={field} className="poker-edit-counter">
                        <span>{label}</span>
                        <div
                          className="poker-edit-stepper"
                          role="group"
                          aria-label={`${label} de ${entry.name}`}
                        >
                          <button
                            type="button"
                            aria-label={`${one} menos a ${entry.name}`}
                            disabled={entry[field] === 0}
                            onClick={() => void setExtras(entry.playerId, field, entry[field] - 1)}
                          >
                            <Minus size={18} strokeWidth={2} aria-hidden="true" />
                          </button>
                          <output aria-label={`${label} de ${entry.name}`}>{entry[field]}</output>
                          <button
                            type="button"
                            aria-label={`${one} más a ${entry.name}`}
                            disabled={!allowed || entry[field] >= MAX_EXTRAS}
                            onClick={() => void setExtras(entry.playerId, field, entry[field] + 1)}
                          >
                            <Plus size={18} strokeWidth={2} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <PokerLateEntry league={league} session={session} busy={busy} change={change} />
      {swapping && (
        <SheetDialog
          title={`Cambiar a ${swapping.name}`}
          subtitle="Quien entre hereda sus recompras, sus add-ons y su puesto si ya estaba eliminado."
          onClose={() => setSwapping(null)}
        >
          <div className="sheet-dialog-body">
            {waiting.length > 0 && (
              <ul className="poker-late-list" aria-label="Jugadores de la liga">
                {waiting.map((player) => (
                  <li key={player.id}>
                    <RosterAvatar playerId={player.id} name={player.name} size={36} />
                    <span>
                      {player.name}
                      {playerNote(player) && <small>{playerNote(player)}</small>}
                    </span>
                    <button
                      type="button"
                      className="glass-btn primary-btn"
                      aria-label={`Poner a ${player.name} en lugar de ${swapping.name}`}
                      disabled={busy}
                      onClick={() => void swap({ newPlayerId: player.id })}
                    >
                      Cambiar
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <TrackerAddPlayer
              busy={busy}
              label="Invitado sin cuenta"
              onAddPlayer={(name) => swap({ guestName: name })}
            />
          </div>
        </SheetDialog>
      )}
    </fieldset>
  );
}
