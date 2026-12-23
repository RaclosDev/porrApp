import SheetDialog from '../SheetDialog';
import type { PokerSession } from '../../services/endpoints/poker';
import PokerFreeTable from './PokerFreeTable';
import PokerPlaceChip from './PokerPlaceChip';
import { euros } from './pokerFormat';
import PokerWhen from './PokerWhen';

interface Props {
  session: PokerSession;
  /** Tope de jugadores del plan de la liga. */
  capacity: number;
  busy?: boolean;
  onAttend: () => void;
  onClose: () => void;
}

/**
 * Quien llega con el enlace de un torneo decide si se apunta: el crupier le enseña la fecha, cuánta
 * gente va, la entrada y dónde se juega, y no se le apunta hasta que lo confirma.
 */
export default function PokerTournamentInviteDialog({
  session,
  capacity,
  busy,
  onAttend,
  onClose,
}: Props) {
  const live = session.startedAt !== null;
  const eliminated = new Set(session.eliminations);
  const seated = session.entries.filter((entry) => !eliminated.has(entry.playerId)).length;
  // Con uno solo en pie ya hay ganador: entrar volvería a abrir la partida.
  const decided = live && eliminated.size > 0 && seated <= 1;
  const full = decided || session.entries.length >= capacity;

  return (
    <SheetDialog title="Te invitan a un torneo" onClose={onClose} className="poker-invite-sheet">
      <div className="sheet-dialog-body poker">
        <PokerFreeTable
          className="poker-invite poker-rsvp"
          heading={<PokerWhen date={session.date} time={session.time} />}
          title={null}
          sides={[
            <dl key="players" className="poker-wall-metric">
              <dt>{live ? 'En mesa' : 'Confirmados'}</dt>
              <dd>{seated}</dd>
            </dl>,
            <dl key="money" className="poker-wall-metric">
              <dt>Entrada</dt>
              <dd>{euros(session.settings.buyInCents)}</dd>
            </dl>,
          ]}
        >
          <p className="marker-ink poker-state">
            {decided
              ? 'Ya hay ganador'
              : full
                ? 'Torneo completo'
                : live
                  ? 'Ya se está jugando'
                  : '¿Te apuntas?'}
          </p>
          {session.place && <PokerPlaceChip place={session.place} />}
          {live && !full && (
            <p className="poker-rsvp-note">
              Si entras ahora, pagas la entrada y recibes las fichas iniciales.
            </p>
          )}
          <div className="poker-invite-actions">
            {!full && (
              <button
                type="button"
                className="glass-btn primary-btn"
                disabled={busy}
                onClick={onAttend}
              >
                {live ? 'Unirme al torneo en curso' : 'Me apunto'}
              </button>
            )}
            <button type="button" className="glass-btn" disabled={busy} onClick={onClose}>
              {full ? 'Vale' : 'Ahora no'}
            </button>
          </div>
        </PokerFreeTable>
      </div>
    </SheetDialog>
  );
}
