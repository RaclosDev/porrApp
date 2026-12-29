import { useEffect, useRef, useState } from 'react';
import type { PokerExtra, PokerSession } from '../../../services/endpoints/poker';
import { useBackToClose } from '../../../hooks/useBackToClose';
import { confirmAction } from '../../../utils/confirmAction';
import { leaveDialog, useUnsavedChanges } from '../../../utils/unsavedChanges';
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

const UNSAVED = 'El reparto que has cambiado no se ha guardado.';

const limitText = ({ limit }: PokerExtra) =>
  limit === null ? 'sin límite' : `máx. ${limit} por jugador`;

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

const prizeList = (prizes: number[]) =>
  prizes.map((prize, index) => `${index + 1}.º ${euros(prize)}`).join(' · ');

/** Cómo se reparte ahora, para saber si otra persona lo ha cambiado. */
const splitOf = ({ settings }: PokerSession) =>
  JSON.stringify([
    settings.prizeShares,
    settings.prizeAmounts ?? null,
    Boolean(settings.prizesByEntries),
  ]);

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
  const [opened, setOpened] = useState(() => splitOf(session));
  const draftNow = () => draftFromSettings(session.settings, session.prizes, true);
  const [start, setStart] = useState(draftNow);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(start);
  useUnsavedChanges(dirty, UNSAVED);
  const asking = useRef(false);
  /** Deja el reparto como está; con algo cambiado, pregunta antes. */
  async function leave() {
    if (asking.current || busy) return;
    asking.current = dirty;
    const go = !dirty || (await confirmAction(leaveDialog(UNSAVED)));
    asking.current = false;
    if (go) onDraft(null);
  }
  useBackToClose(() => void leave(), draft !== null);
  const latest = useRef(session);
  useEffect(() => {
    latest.current = session;
  });

  async function savePrizes() {
    if (!draft || !draftValid(draft, session.potCents)) return;
    // Lo que otra persona acaba de poner no se borra sin decir qué es, aunque cambie mientras se pregunta.
    for (let seen = opened; seen !== splitOf(latest.current);) {
      const { prizes, potCents } = latest.current;
      seen = splitOf(latest.current);
      const sure = await confirmAction({
        title: 'Otra persona ha cambiado el reparto',
        message: '¿Lo cambias por el tuyo?',
        details: [
          `El suyo: ${prizeList(prizes)}`,
          `El tuyo: ${prizeList(draftPrizes(draft, potCents))}`,
        ],
        confirmLabel: 'Guardar el mío',
        tone: 'neutral',
      });
      if (!sure) return;
      setOpened(seen);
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
      {session.prizes.length > session.entries.length && (
        <p className="poker-total is-off" role="alert">
          Hay {session.prizes.length} premios para {session.entries.length} jugadores.
        </p>
      )}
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
                  Hasta el {cutoffText(levels, rebuy.throughLevel)} · {limitText(rebuy)}
                </small>
              </span>
            </li>
          )}
          {addOn && (
            <li>
              <BagIcon />
              <span>
                <strong>Add-on</strong> {euros(addOn.costCents)} → {chips(addOn.chips)} fichas
                <small>
                  Hasta el {cutoffText(levels, addOn.throughLevel)} · {limitText(addOn)}
                </small>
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
                Quedaría: {prizeList(draftPrizes(draft, session.potCents))}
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
                onClick={() => void leave()}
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
              setOpened(splitOf(session));
              const now = draftNow();
              setStart(now);
              onDraft(now);
            }}
          >
            Cambiar reparto
          </button>
        ))}
    </section>
  );
}
