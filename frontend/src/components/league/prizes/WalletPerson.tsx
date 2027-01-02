import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, Ticket, Trash2, Trophy } from 'lucide-react';
import toast from 'react-hot-toast';
import { addCashMove, removeCashMove } from '../../../services/api';
import type { LeaguePrizes } from '../../../services/endpoints/prizes';
import { queryKeys } from '../../../services/queryKeys';
import { confirmAction } from '../../../utils/confirmAction';
import { errorMessage } from '../../../utils/errors';
import { displayRoundLabel } from '../../../utils/matchday';
import { parseEuros } from '../../../utils/prizes';
import type { WalletLine, WalletRow } from '../../../utils/wallet';
import Field from '../../Field';
import Tabs from '../../Tabs';
import { money, periodTitle } from './prizeText';

type Direction = 'in' | 'out';

const MAX_CENTS = 1_000_000;

const ICONS = {
  fee: Ticket,
  prize: Trophy,
  opening: ArrowDownLeft,
  paid: ArrowDownLeft,
  payout: ArrowUpRight,
};

const dayFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });

function lineText({ kind, cents, labels, move }: WalletLine) {
  if (kind === 'fee') return { title: periodTitle(labels), detail: 'Cuota' };
  if (kind === 'prize') return { title: periodTitle(labels), detail: 'Premio' };
  if (kind === 'paid') return { title: 'Ha puesto', detail: periodTitle(labels) };
  if (kind === 'payout') return { title: 'Se le ha pagado', detail: periodTitle(labels) };
  if (kind === 'opening') return { title: 'Ya había puesto', detail: 'Antes del saldo' };
  return {
    title: cents > 0 ? 'Ha puesto' : 'Se le ha pagado',
    detail: move ? dayFormat.format(new Date(move.at)) : '',
  };
}

interface Props {
  leagueId: number;
  row: WalletRow;
  lines: WalletLine[];
  noun: string;
  feeCents: number;
  /** Jornadas que quedan por jugar. */
  ahead: number;
  administers: boolean;
  /** La próxima jornada sin empezar; sin ella no hay nada que pausar. */
  next?: string;
  saving: boolean;
  /** Solo para quien administra. */
  onPause?: (paused: boolean) => void;
  /** Queda alguien más jugando: sin nadie no hay bote. */
  canPause: boolean;
  onBack: () => void;
}

/** El saldo de una persona: apuntar lo que da o lo que se le paga, y todo lo que lo ha movido. */
export default function WalletPerson({
  leagueId,
  row,
  lines,
  noun,
  feeCents,
  ahead,
  administers,
  next,
  saving,
  onPause,
  canPause,
  onBack,
}: Props) {
  const queryClient = useQueryClient();
  const [direction, setDirection] = useState<Direction>('in');
  const [amount, setAmount] = useState('');
  const cents = parseEuros(amount);
  const valid = cents != null && cents > 0 && cents <= MAX_CENTS;

  const saved = (prizes: LeaguePrizes) =>
    queryClient.setQueryData(queryKeys.leaguePrizes(leagueId), prizes);
  // El mismo identificador hasta que entra: si se corta la red, reintentar no lo apunta dos veces.
  const requestId = useRef<string>(undefined);
  const add = useMutation({
    mutationFn: (signed: number) => {
      requestId.current ??= crypto.randomUUID();
      return addCashMove(leagueId, {
        key: row.player.key,
        cents: signed,
        requestId: requestId.current,
      });
    },
    onSuccess: (prizes) => {
      requestId.current = undefined;
      saved(prizes);
      setAmount('');
      setDirection('in');
    },
    onError: (reason) => toast.error(errorMessage(reason, 'No se pudo apuntar el dinero')),
  });
  const remove = useMutation({
    mutationFn: (id: number) => removeCashMove(leagueId, id),
    onSuccess: saved,
    onError: (reason) => toast.error(errorMessage(reason, 'No se pudo quitar el apunte')),
  });

  /** Otra cantidad es otro apunte. */
  const write = (text: string) => {
    requestId.current = undefined;
    setAmount(text);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid && !add.isPending) add.mutate(direction === 'in' ? cents : -cents);
  };
  const askRemove = async (id: number, text: string) => {
    const confirmed = await confirmAction({
      title: '¿Quitar este apunte?',
      message: `${text}. El saldo de ${row.player.name} vuelve a como estaba.`,
      confirmLabel: 'Quitar',
    });
    if (confirmed) remove.mutate(id);
  };

  const away = row.gone || row.paused;
  const toTheEnd = ahead * feeCents - row.cents;
  const quick = (
    direction === 'out'
      ? [{ label: 'Todo', cents: row.cents }]
      : [
          { label: 'Lo que debe', cents: -row.cents },
          ...(away || ahead < 5 ? [] : [{ label: `5 ${noun}s`, cents: 5 * feeCents }]),
          ...(away || ahead === 0 ? [] : [{ label: 'Hasta el final', cents: toTheEnd }]),
        ]
  ).filter((option) => option.cents > 0);

  return (
    <>
      <div className="prizes-nav">
        <button type="button" className="prizes-step" onClick={onBack} aria-label="Volver">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <h3 className="prizes-period">{row.player.name}</h3>
        <span className={`wallet-total${row.cents < 0 ? ' is-owed' : ''}`} aria-live="polite">
          {money(row.cents)}
        </span>
      </div>

      {administers && (
        <form className="prizes-form wallet-form" onSubmit={submit}>
          <Tabs<Direction>
            fill
            aria-label="Qué se apunta"
            value={direction}
            onChange={(next) => {
              setDirection(next);
              write('');
            }}
            items={[
              { id: 'in', label: 'Me da' },
              { id: 'out', label: 'Le pago' },
            ]}
          />
          <Field
            label="Cantidad"
            error={
              amount.trim() && !valid
                ? 'Entre 0,01 € y 10.000 €, con dos decimales como mucho.'
                : undefined
            }
          >
            {(control) => (
              <span className="wallet-amount">
                <span className="prizes-unit" data-unit="€">
                  <input
                    {...control}
                    className="glass-input"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="5"
                    maxLength={8}
                    value={amount}
                    onChange={(event) => write(event.target.value)}
                  />
                </span>
                <button
                  type="submit"
                  className="glass-btn primary-btn"
                  disabled={!valid || add.isPending}
                >
                  Apuntar
                </button>
              </span>
            )}
          </Field>
          {quick.length > 0 && (
            <div className="wallet-quick">
              {quick.map((option) => (
                <button
                  key={option.label}
                  type="button"
                  className="wallet-chip"
                  onClick={() => write(String(option.cents / 100).replace('.', ','))}
                >
                  {option.label} <strong>{money(option.cents)}</strong>
                </button>
              ))}
            </div>
          )}
        </form>
      )}

      {next && !row.gone && (row.paused || onPause) && (
        <div className="prizes-balance wallet-pause">
          <span className="prizes-balance-name">
            {row.paused ? 'En pausa' : `¿No juega unas ${noun}s?`}
            <small>
              {row.paused
                ? 'No paga ni gana botes.'
                : `Desde la ${displayRoundLabel(next).toLowerCase()} no paga ni gana botes.`}
            </small>
          </span>
          {onPause && (
            <button
              type="button"
              className="glass-btn"
              disabled={saving || (!row.paused && !canPause)}
              onClick={() => onPause(!row.paused)}
            >
              {row.paused ? 'Vuelve a jugar' : 'Pausar'}
            </button>
          )}
        </div>
      )}

      {lines.length > 0 ? (
        <ul className="prizes-balances" aria-label="Movimientos">
          {lines.map((line) => {
            const { title, detail } = lineText(line);
            const Icon =
              line.kind === 'cash'
                ? line.cents > 0
                  ? ArrowDownLeft
                  : ArrowUpRight
                : ICONS[line.kind];
            return (
              <li key={line.id} className="prizes-balance">
                <span className={`wallet-icon is-${line.kind}`} aria-hidden="true">
                  <Icon size={16} />
                </span>
                <span className="prizes-balance-name">
                  {title}
                  <small>{detail}</small>
                </span>
                <span className={`prizes-balance-cents${line.cents > 0 ? ' is-in' : ''}`}>
                  {line.cents > 0 ? '+' : ''}
                  {money(line.cents)}
                </span>
                {administers && line.move && (
                  <button
                    type="button"
                    className="wallet-remove"
                    disabled={remove.isPending}
                    aria-label={`Quitar: ${title}, ${money(Math.abs(line.cents))}`}
                    onClick={() =>
                      line.move &&
                      void askRemove(line.move.id, `${title} ${money(Math.abs(line.cents))}`)
                    }
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="sheet-dialog-status">Sin movimientos todavía.</p>
      )}
    </>
  );
}
