import { useState } from 'react';
import toast from 'react-hot-toast';
import type { PokerSession } from '../../../services/endpoints/poker';
import AnimatedNumber from '../../AnimatedNumber';
import { RosterAvatar } from '../../RosterFaces';
import { BagIcon, BulletIcon } from '../PokerBadges';
import PokerPrizeShares, {
  draftFromSettings,
  draftPrizes,
  draftValid,
  prizeCommand,
  sharesTotal,
  type PrizeDraft,
} from '../PokerPrizeShares';
import { chips, cutoffText, euros, eurosRounded } from '../pokerFormat';
import { prizePercents } from '../pokerPayouts';
import type { LiveEntry, SendCommand } from './liveTypes';

interface Props {
  session: PokerSession;
  winner: LiveEntry | null;
  owner: boolean;
  busy: boolean;
  /** Reparto que se está cambiando; null si no se está editando. */
  draft: PrizeDraft | null;
  onDraft: (draft: PrizeDraft | null) => void;
  onCommand: SendCommand;
}

/** El bote, lo que se lleva cada puesto y las reglas de recompra; quien organiza cambia el reparto aquí. */
export default function PokerLivePrizes({
  session,
  winner,
  owner,
  busy,
  draft,
  onDraft,
  onCommand,
}: Props) {
  const { levels, rebuy, addOn, prizeAmounts } = session.settings;
  const percents = session.settings.prizesByEntries
    ? prizePercents(session.prizes, session.potCents)
    : session.settings.prizeShares;

  const leftover = session.potCents - sharesTotal(session.prizes);

  /** El reparto del que parte lo que se está cambiando. */
  const now = JSON.stringify([session.settings.prizeShares, prizeAmounts]);
  const [opened, setOpened] = useState(now);

  async function savePrizes() {
    if (!draft || !draftValid(draft, session.potCents)) return;
    if (opened !== now) {
      setOpened(now);
      toast.error('Otra persona ha cambiado el reparto. Revisa y guarda de nuevo.');
      return;
    }
    // Si no se guarda, el editor sigue abierto con lo escrito para reintentarlo.
    if (await onCommand('SET_PRIZES', undefined, prizeCommand(draft))) onDraft(null);
  }

  return (
    <section className="paper-panel album-sheet poker-panel">
      <h2>Premios</h2>
      <p className="poker-pot">
        <span>Bote</span>
        <strong>
          <AnimatedNumber value={session.potCents} format={eurosRounded} />
        </strong>
      </p>
      <ol className="poker-prizes">
        {session.prizes.map((prize, index) => {
          const place = index + 1;
          const player =
            place === 1
              ? winner
              : session.entries.find(
                  (entry) =>
                    entry.playerId === session.eliminations[session.entries.length - place],
                );
          return (
            <li key={index} className={`poker-prize is-place-${Math.min(place, 4)}`}>
              <span className="poker-prize-place">{place}.º</span>
              <span className="poker-prize-who">
                {player ? (
                  <span className="poker-player">
                    <RosterAvatar playerId={player.playerId} name={player.name} size={28} />
                    {player.name}
                  </span>
                ) : (
                  <span className="poker-note">Por decidir</span>
                )}
                <small>
                  {prizeAmounts && !session.settings.prizesByEntries
                    ? 'Cantidad fija'
                    : `${percents[index]} % del bote`}
                </small>
              </span>
              <strong>
                <AnimatedNumber value={prize} format={eurosRounded} />
              </strong>
            </li>
          );
        })}
      </ol>
      {leftover > 0 && (
        <p className="poker-history-leftover">
          <span>Sobran</span> <strong>{euros(leftover)}</strong>
        </p>
      )}
      {(rebuy || addOn) && (
        <ul className="poker-extra-rules">
          {rebuy && (
            <li>
              <BulletIcon />
              <span>
                <strong>Recompra</strong> {euros(rebuy.costCents)} → {chips(rebuy.chips)} fichas
                <small>
                  Hasta el {cutoffText(levels, rebuy.throughLevel)} ·{' '}
                  {rebuy.limit === null ? 'sin límite' : `máx. ${rebuy.limit} por jugador`}
                </small>
              </span>
            </li>
          )}
          {addOn && (
            <li>
              <BagIcon />
              <span>
                <strong>Add-on</strong> {euros(addOn.costCents)} → {chips(addOn.chips)} fichas
                <small>Hasta el {cutoffText(levels, addOn.throughLevel)} · uno por jugador</small>
              </span>
            </li>
          )}
        </ul>
      )}
      {owner &&
        (draft ? (
          <form
            className="poker-form poker-prize-editor panel-in"
            aria-label="Cambiar el reparto de premios"
            onSubmit={(event) => {
              event.preventDefault();
              void savePrizes();
            }}
          >
            <PokerPrizeShares
              draft={draft}
              onChange={onDraft}
              pot={session.potCents}
              maxPlaces={session.entries.length}
              disabled={busy}
            />
            {draftValid(draft, session.potCents) && (
              <p className="poker-note">
                Quedaría:{' '}
                {draftPrizes(draft, session.potCents)
                  .map((prize, index) => `${index + 1}.º ${euros(prize)}`)
                  .join(' · ')}
              </p>
            )}
            <div className="poker-actions">
              <button
                type="submit"
                className="glass-btn primary-btn"
                disabled={busy || !draftValid(draft, session.potCents)}
              >
                Guardar reparto
              </button>
              <button
                type="button"
                className="glass-btn"
                disabled={busy}
                onClick={() => onDraft(null)}
              >
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="poker-link-btn poker-prize-edit"
            disabled={busy}
            onClick={() => {
              setOpened(now);
              onDraft(draftFromSettings(session.settings, session.prizes, true));
            }}
          >
            Cambiar reparto
          </button>
        ))}
    </section>
  );
}
