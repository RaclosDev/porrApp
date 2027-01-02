import { ChevronRight, Settings } from 'lucide-react';
import type { WalletRow } from '../../../utils/wallet';
import { UserAvatar } from '../../Avatar';
import { money } from './prizeText';

interface Props {
  rows: WalletRow[];
  noun: string;
  mustHaveFunds: boolean;
  feeCents: number;
  /** Quién mira: su fila lo dice, y la puede abrir aunque no administre. */
  ownKey: string;
  administers: boolean;
  onOpen: (key: string) => void;
  onEdit?: () => void;
}

/** Qué da de sí el saldo: «Para 4 jornadas», «Debe 1 €». */
function walletNote(row: WalletRow, noun: string, mustHaveFunds: boolean, feeCents: number) {
  if (row.gone) return 'Ya no está en la liga';
  if (row.paused) return row.cents < 0 ? 'Debe · En pausa' : 'En pausa';
  if (row.cents < 0) return 'Debe';
  if (row.toTheEnd) return 'Hasta el final';
  if (row.covers > 0) return `Para ${row.covers} ${noun}${row.covers === 1 ? '' : 's'}`;
  if (mustHaveFunds && row.cents < feeCents) return `No entra en la próxima ${noun}`;
  return row.cents > 0 ? `No llega para otra ${noun}` : 'Sin saldo';
}

/** El saldo de cada persona; quien debe, arriba. Al tocar a alguien se apunta su dinero y se ven sus movimientos. */
export default function WalletView({
  rows,
  noun,
  mustHaveFunds,
  feeCents,
  ownKey,
  administers,
  onOpen,
  onEdit,
}: Props) {
  const held = rows.reduce((sum, row) => sum + Math.max(0, row.cents), 0);
  const owed = rows.reduce((sum, row) => sum + Math.max(0, -row.cents), 0);
  return (
    <>
      <div className="prizes-pot">
        <span className="prizes-pot-total">
          <small>En saldos</small>
          <strong>{money(held)}</strong>
        </span>
        {owed > 0 && <span className="wallet-owed">Deben {money(owed)}</span>}
        {onEdit && (
          <button
            type="button"
            className="prizes-step"
            onClick={onEdit}
            aria-label="Configurar los premios"
          >
            <Settings size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <ul className="prizes-balances" aria-label="Saldos">
        {rows.map((row) => {
          const own = row.player.key === ownKey;
          const body = (
            <>
              <UserAvatar
                url={row.player.avatarUrl}
                userId={row.player.userId}
                name={row.player.name}
                size={36}
              />
              <span className="prizes-balance-name">
                {row.player.name}
                {own && ' (tú)'}
                <small>{walletNote(row, noun, mustHaveFunds, feeCents)}</small>
              </span>
              <span className={`prizes-balance-cents${row.cents < 0 ? ' is-owed' : ''}`}>
                {money(row.cents)}
              </span>
            </>
          );
          return (
            <li key={row.player.key}>
              {administers || own ? (
                <button
                  type="button"
                  className="prizes-balance wallet-row"
                  onClick={() => onOpen(row.player.key)}
                >
                  {body}
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ) : (
                <div className="prizes-balance">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
