import { List, LogOut, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { bidPoints, signed } from '../boardFormat';
import Crown from '../sheet/Crown';
import { aheadIn } from '../sheet/PadSeat';
import SideFaces from '../sheet/SideFaces';
import RoundsHistory from './RoundsHistory';
import type { TableProps } from './TableMode';
import type { BidsTool } from './tableTools';
import { useTableState } from './useTableState';

const MAX_CARDS = 20;

interface Round {
  cards: number;
  bids: Record<number, number>;
  made: Record<number, number>;
}

/**
 * Bazas: primero pide cada uno, empezando por la izquierda de quien reparte; se juega con lo pedido a la vista, y
 * al acabar se dice lo que ha hecho cada uno.
 */
export default function BidsTable({
  match,
  label,
  actions,
  onClose,
  onFinish,
  tool,
}: TableProps & { tool: BidsTool }) {
  const { sides, entries } = match;
  // Las cartas de cada ronda son las bazas que se hicieron: la siguiente sigue subiendo o bajando.
  const dealt = entries.map((entry) =>
    entry.values.reduce((sum, value) => sum + (value.extras?.made ?? 0), 0),
  );
  const last = dealt[dealt.length - 1] ?? 0;
  const down = dealt.length > 1 && last < dealt[dealt.length - 2];
  const table = useTableState<Round>(`${match.id}:${entries.length}`, () => ({
    cards: Math.min(MAX_CARDS, Math.max(1, last + (down ? -1 : 1))),
    bids: {},
    made: {},
  }));
  const { cards, bids, made } = table.now;
  const setup = useTableState(`${match.id}:setup`, () => ({ dealer: 0 }));
  const dealer = (entries.length + setup.now.dealer) % sides.length;
  const order = sides.map((_, step) => sides[(dealer + 1 + step) % sides.length]);
  const bidding = order.some((side) => bids[side.id] === undefined);
  const [playing, setPlaying] = useState(true);
  const [listed, setListed] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const values = bidding ? bids : made;
  const next = order.find((side) => values[side.id] === undefined);
  const current = order.find((side) => side.id === picked) ?? next;
  const total = (all: Record<number, number>) =>
    Object.values(all).reduce((sum, amount) => sum + amount, 0);
  const waiting = !bidding && playing && total(made) === 0 && Object.keys(made).length === 0;
  const complete = !bidding && !next;
  // A quien reparte no le pueden salir las cuentas: la suma de lo pedido no puede ser la de las bazas.
  const missing = order.filter((side) => bids[side.id] === undefined);
  const banned =
    tool.lastCannotMatch && bidding && missing.length === 1 && missing[0] === current
      ? cards - total(bids)
      : null;
  const ahead = aheadIn(match);

  const say = (amount: number) => {
    if (!current) return;
    setPicked(null);
    table.change((now) => ({
      ...now,
      [bidding ? 'bids' : 'made']: { ...(bidding ? now.bids : now.made), [current.id]: amount },
    }));
  };
  const setCards = (delta: number) =>
    table.change((now) => ({
      ...now,
      cards: Math.min(MAX_CARDS, Math.max(1, now.cards + delta)),
      bids: {},
      made: {},
    }));
  const save = async () => {
    const saved = await actions.add(
      sides.map((side) => ({
        sideId: side.id,
        points: bidPoints(bids[side.id], made[side.id], match.gameName),
        won: false,
        extras: { bid: bids[side.id], made: made[side.id] },
      })),
      entries.length,
    );
    if (saved) setPlaying(true);
  };

  const asked = total(bids);
  const status = bidding
    ? `Pide ${current ? label(current) : ''}`
    : waiting
      ? asked === cards
        ? 'Cuadran'
        : asked > cards
          ? `Sobran ${asked - cards}`
          : `Faltan ${cards - asked}`
      : complete
        ? total(made) === cards
          ? 'Todo cuadra'
          : `Suman ${total(made)} bazas de ${cards}`
        : `Hace ${current ? label(current) : ''}`;
  return (
    <>
      <div className="rounds is-bids">
        <header className="tally-bar">
          <button type="button" aria-label="Salir" onClick={onClose}>
            <LogOut size={22} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="tally-hand"
            aria-label={`Ronda ${entries.length + 1}. Reparte ${label(sides[dealer])}: pasar al siguiente`}
            onClick={() => setup.change((now) => ({ dealer: now.dealer + 1 }))}
          >
            Ronda {entries.length + 1}
            <small>Reparte {label(sides[dealer])}</small>
          </button>
          <button
            type="button"
            aria-label="Rondas anteriores"
            disabled={entries.length === 0}
            onClick={() => setListed(true)}
          >
            <List size={22} aria-hidden="true" />
          </button>
        </header>
        <div className="bids-cards">
          <button type="button" aria-label="Una carta menos" onClick={() => setCards(-1)}>
            −
          </button>
          <span>
            <strong>{cards}</strong> {cards === 1 ? 'carta' : 'cartas'}
          </span>
          <button type="button" aria-label="Una carta más" onClick={() => setCards(1)}>
            +
          </button>
        </div>
        <ul className={`rounds-list${sides.length > 5 ? ' is-many' : ''}`}>
          {order.map((side) => {
            const points =
              bids[side.id] !== undefined && made[side.id] !== undefined
                ? bidPoints(bids[side.id], made[side.id], match.gameName)
                : null;
            return (
              <li key={side.id}>
                <button
                  type="button"
                  className={side === current && !waiting ? 'is-active' : undefined}
                  aria-pressed={side === current && !waiting}
                  aria-disabled={waiting || undefined}
                  onClick={() => !waiting && setPicked(side.id)}
                >
                  <span className="rounds-face">
                    {ahead.includes(side.id) && <Crown />}
                    <SideFaces side={side} size={36} />
                  </span>
                  <span className="rounds-name">
                    <span>{label(side)}</span>
                    <small>
                      {match.state.sides.find((one) => one.sideId === side.id)?.total ?? 0}
                      {points !== null && ` ${signed(points)}`}
                    </small>
                  </span>
                  <strong className={bids[side.id] === undefined ? 'is-empty' : undefined}>
                    {made[side.id] !== undefined && `${made[side.id]}/`}
                    {bids[side.id] ?? '–'}
                  </strong>
                </button>
              </li>
            );
          })}
        </ul>
        <p className="bids-status" role="status">
          {status}
        </p>
        {!waiting && current && (
          <div
            className="bids-pad"
            role="group"
            aria-label={`${bidding ? 'Pide' : 'Hace'} ${label(current)}`}
          >
            {Array.from({ length: cards + 1 }, (_, amount) => (
              <button
                key={amount}
                type="button"
                disabled={amount === banned}
                onClick={() => say(amount)}
              >
                {amount}
              </button>
            ))}
          </div>
        )}
        <div className="rounds-actions">
          <button
            type="button"
            className="table-btn"
            disabled={!table.canUndo}
            onClick={() => {
              setPicked(null);
              table.undo();
            }}
          >
            <Undo2 size={20} aria-hidden="true" /> Deshacer
          </button>
          {waiting ? (
            <button type="button" className="table-btn is-main" onClick={() => setPlaying(false)}>
              Ya hemos jugado
            </button>
          ) : (
            <button
              type="button"
              className="table-btn is-main"
              disabled={!complete || actions.busy}
              onClick={() => void save()}
            >
              Apuntar ronda
            </button>
          )}
        </div>
      </div>
      {listed && (
        <RoundsHistory
          match={match}
          label={label}
          actions={actions}
          onClose={() => setListed(false)}
          onFinish={onFinish}
          cell={(value) =>
            `${value?.extras?.made ?? 0}/${value?.extras?.bid ?? 0} ${signed(value?.points ?? 0)}`
          }
        />
      )}
    </>
  );
}
