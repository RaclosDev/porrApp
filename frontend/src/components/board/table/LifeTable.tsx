import { ArrowLeftRight, Dices, History, LogOut, Menu, Trophy, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePortrait } from './usePortrait';
import LifeDetails, { type Rival } from './LifeDetails';
import LifeSeatPanel from './LifeSeatPanel';
import {
  changeCounter,
  changeLife,
  footprint,
  hitBy,
  hitRivals,
  newGame,
  outBy,
  spare,
  togglePartners,
} from './lifeGame';
import TableDialog from './TableDialog';
import type { TableProps } from './TableMode';
import { seating, type LifeTool, type Turn } from './tableTools';
import { useTableState } from './useTableState';

type Open = { kind: 'seat'; id: number; turn: Turn } | { kind: 'menu' | 'log' | 'winner' } | null;

const SPIN_STEP_MS = 90;

const anyOf = (ids: number[]) => ids[Math.floor(Math.random() * ids.length)];

/**
 * Contador de vidas. En un duelo, perder una partida la apunta y empieza la siguiente; con más gente, quien cae
 * queda en su puesto y los demás siguen. Nada se apunta sin confirmarlo.
 */
export default function LifeTable({
  match,
  label,
  actions,
  onClose,
  tool,
}: TableProps & { tool: LifeTool }) {
  const duel = match.sheet === 'VERSUS';
  const ids = match.sides.map((side) => side.id);
  const setup = useTableState<{ order: number[]; start: number; starter: number | null }>(
    `${match.id}:setup`,
    () => ({ order: ids, start: tool.start, starter: null }),
  );
  const { order, start } = setup.now;
  // En un duelo, cada partida del mejor de tres empieza de cero.
  const table = useTableState(`${match.id}:${duel ? match.entries.length : 'all'}`, () =>
    newGame(ids, start, setup.now.starter),
  );
  const state = table.now;
  const [open, setOpen] = useState<Open>(null);
  const [swapping, setSwapping] = useState<number[] | null>(null);
  const [spinning, setSpinning] = useState<number | null>(null);
  const spin = useRef(0);
  useEffect(() => () => window.clearInterval(spin.current), []);
  const portrait = usePortrait();

  const nameOf = (id: number) => {
    const side = match.sides.find((one) => one.id === id);
    return side ? label(side) : '?';
  };
  const serverSide = (id: number) => match.state.sides.find((side) => side.sideId === id);
  const isOut = (id: number) => !duel && !!serverSide(id)?.eliminated;
  const standing = ids.filter((id) => !isOut(id));
  const falling = match.state.finished
    ? []
    : standing.filter(
        (id) =>
          outBy(state.seats[id], tool) && state.seats[id].spared !== footprint(state.seats[id]),
      );
  const reached =
    tool.goal !== undefined && !match.state.finished
      ? ids.find(
          (id) =>
            state.seats[id].life >= tool.goal! &&
            state.seats[id].spared !== footprint(state.seats[id]),
        )
      : undefined;

  const wins = async (winner: number) => {
    const loser = ids.find((id) => id !== winner) ?? null;
    const saved = await actions.add(
      ids.map((id) => ({ sideId: id, won: id === winner, extras: null })),
      match.entries.length,
    );
    // La siguiente la empieza quien ha perdido.
    if (saved) setup.change((now) => ({ ...now, starter: loser }));
  };
  const fall = (fallen: number[]) =>
    actions.add(
      ids.map((id) => ({
        sideId: id,
        points: standing.includes(id) && !fallen.includes(id) ? 1 : 0,
        won: false,
        extras: null,
      })),
      match.entries.length,
    );
  const leave = (id: number) => {
    setOpen(null);
    void (duel ? wins(ids.find((other) => other !== id)!) : fall([id]));
  };
  const restart = (nextStart = start) => {
    setup.change((now) => ({ ...now, start: nextStart }));
    table.change((now) => newGame(ids, nextStart, now.starter, now));
    setOpen(null);
  };

  // Recién empezada la siguiente, deshacer recupera la que se acaba de apuntar.
  const back = duel && !table.canUndo ? match.entries[match.entries.length - 1] : undefined;

  const whoStarts = () => {
    setOpen(null);
    const chosen = anyOf(standing);
    const settle = () => table.change((now) => ({ ...now, starter: chosen }));
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return settle();
    // La luz da un par de vueltas y se para en quien empieza.
    const round = order.filter((id) => standing.includes(id));
    let left = round.length * 2 + round.indexOf(chosen) + 1;
    let at = 0;
    window.clearInterval(spin.current);
    spin.current = window.setInterval(() => {
      setSpinning(round[at++ % round.length]);
      if (--left > 0) return;
      window.clearInterval(spin.current);
      window.setTimeout(() => setSpinning(null), 900);
      settle();
    }, SPIN_STEP_MS);
  };

  const pickSeat = (id: number) => {
    const chosen = swapping ?? [];
    if (chosen.length === 0) return setSwapping([id]);
    const [first] = chosen;
    setup.change((now) => ({
      ...now,
      order: now.order.map((one) => (one === first ? id : one === id ? first : one)),
    }));
    setSwapping(null);
  };

  const lastFall = match.entries[match.entries.length - 1];
  const rows = seating(order.length, portrait);
  let seatAt = 0;
  const details = open?.kind === 'seat' ? open : null;
  const rivalsOf = (id: number): Rival[] =>
    order
      .filter((other) => other !== id)
      .flatMap((other) => [
        { key: String(other), name: nameOf(other) },
        ...(state.seats[other].partners
          ? [{ key: `${other}:2`, name: `${nameOf(other)} (2.º)` }]
          : []),
      ]);

  return (
    <>
      <div className="life-table">
        {rows.map((row, index) => (
          <div key={index} className="life-row">
            {row.map((turn) => {
              const id = order[seatAt++];
              return (
                <LifeSeatPanel
                  key={duel ? `${id}-${match.entries.length}` : id}
                  name={nameOf(id)}
                  color={ids.indexOf(id)}
                  turn={turn}
                  seat={state.seats[id]}
                  tool={tool}
                  wins={duel && match.rules.target ? (serverSide(id)?.wins ?? 0) : undefined}
                  starts={state.starter === id && spinning === null}
                  monarch={state.monarch === id}
                  out={isOut(id) ? (serverSide(id)?.placement ?? null) : undefined}
                  lit={spinning === id}
                  picking={
                    swapping
                      ? { chosen: swapping.includes(id), onPick: () => pickSeat(id) }
                      : undefined
                  }
                  onLife={(delta) =>
                    table.change((now) => changeLife(now, id, delta, nameOf(id), tool))
                  }
                  onDetails={() => setOpen({ kind: 'seat', id, turn })}
                />
              );
            })}
          </div>
        ))}
        <div className={`table-hub${rows.length === 3 ? ' is-high' : ''}`}>
          <button
            type="button"
            aria-label="Deshacer"
            disabled={back ? actions.busy : !table.canUndo}
            onClick={() => (back ? void actions.remove(back.id) : table.undo())}
          >
            <Undo2 size={22} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Opciones" onClick={() => setOpen({ kind: 'menu' })}>
            <Menu size={22} aria-hidden="true" />
          </button>
        </div>
        {swapping && (
          <p className="table-hint" role="status">
            {swapping.length ? 'Y con quién se cambia' : 'Toca a quien se mueve'}
          </p>
        )}
      </div>

      {details && (
        <TableDialog
          title={nameOf(details.id)}
          turn={details.turn}
          wide={!isOut(details.id)}
          onClose={() => setOpen(null)}
        >
          {isOut(details.id) ? (
            <div className="table-choices">
              <button
                type="button"
                className="table-btn"
                // Solo la última caída: las de después cuentan con que esta ya no estaba.
                disabled={
                  actions.busy ||
                  !lastFall ||
                  match.entries
                    .slice(0, -1)
                    .some(
                      (entry) => !entry.values.find((value) => value.sideId === details.id)?.points,
                    )
                }
                onClick={() => {
                  setOpen(null);
                  table.change((now) => spare(now, [details.id]));
                  void actions.remove(lastFall.id);
                }}
              >
                Vuelve a la partida
              </button>
            </div>
          ) : (
            <LifeDetails
              seat={state.seats[details.id]}
              tool={tool}
              rivals={rivalsOf(details.id)}
              monarch={state.monarch === details.id}
              duel={duel}
              onHit={(key, delta) =>
                table.change((now) => hitBy(now, details.id, key, delta, nameOf(details.id)))
              }
              onCounter={(counter, delta) =>
                table.change((now) =>
                  changeCounter(now, details.id, counter, delta, nameOf(details.id)),
                )
              }
              onRivals={(drain) =>
                table.change((now) =>
                  hitRivals(
                    now,
                    details.id,
                    standing.filter((id) => id !== details.id),
                    1,
                    drain,
                    nameOf(details.id),
                  ),
                )
              }
              onPartners={() => table.change((now) => togglePartners(now, details.id))}
              onMonarch={() =>
                table.change((now) => ({
                  ...now,
                  monarch: now.monarch === details.id ? null : details.id,
                }))
              }
              onBlow={(amount) =>
                table.change((now) =>
                  changeLife(now, details.id, -amount, nameOf(details.id), tool),
                )
              }
              onOut={() => leave(details.id)}
            />
          )}
          <button
            type="button"
            className="table-btn is-main table-done"
            onClick={() => setOpen(null)}
          >
            Listo
          </button>
        </TableDialog>
      )}

      {!details && falling.length > 0 && (
        <TableDialog
          title={
            duel
              ? falling.length > 1
                ? 'Caéis a la vez'
                : `Gana ${nameOf(ids.find((id) => id !== falling[0])!)}`
              : `${falling.map(nameOf).join(' y ')}: ${outBy(state.seats[falling[0]], tool)!.toLowerCase()}`
          }
        >
          <div className="table-choices">
            <button
              type="button"
              className="table-btn is-main"
              disabled={actions.busy}
              onClick={() => {
                if (!duel) return void fall(falling);
                if (falling.length > 1) return restart();
                void wins(ids.find((id) => id !== falling[0])!);
              }}
            >
              {duel ? (falling.length > 1 ? 'Repetir' : 'Apuntar') : 'Fuera'}
            </button>
            <button
              type="button"
              className="table-btn"
              onClick={() => table.change((now) => spare(now, falling))}
            >
              Seguir
            </button>
          </div>
        </TableDialog>
      )}

      {!details && reached !== undefined && (
        <TableDialog title={`Gana ${nameOf(reached)}`}>
          <div className="table-choices">
            <button
              type="button"
              className="table-btn is-main"
              disabled={actions.busy}
              onClick={() => void wins(reached)}
            >
              Apuntar
            </button>
            <button
              type="button"
              className="table-btn"
              onClick={() => table.change((now) => spare(now, [reached]))}
            >
              Seguir
            </button>
          </div>
        </TableDialog>
      )}

      {open?.kind === 'menu' && (
        <TableDialog title={match.gameName} wide onClose={() => setOpen(null)}>
          {tool.starts.length > 1 && (
            <fieldset className="table-starts">
              <legend>Empezar de cero con</legend>
              {tool.starts.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  className="table-btn"
                  aria-pressed={amount === state.start}
                  // Con gente ya fuera, volver a empezar no los devuelve a la mesa.
                  disabled={standing.length < ids.length}
                  onClick={() => restart(amount)}
                >
                  {amount}
                </button>
              ))}
            </fieldset>
          )}
          <div className="table-menu">
            <button type="button" onClick={whoStarts}>
              <Dices size={22} aria-hidden="true" /> ¿Quién empieza?
            </button>
            {ids.length > 2 && (
              <button
                type="button"
                onClick={() => {
                  setOpen(null);
                  setSwapping([]);
                }}
              >
                <ArrowLeftRight size={22} aria-hidden="true" /> Cambiar sitios
              </button>
            )}
            <button type="button" onClick={() => setOpen({ kind: 'log' })}>
              <History size={22} aria-hidden="true" /> Qué ha pasado
            </button>
            <button type="button" onClick={() => setOpen({ kind: 'winner' })}>
              <Trophy size={22} aria-hidden="true" /> Alguien gana ya
            </button>
            <button type="button" onClick={onClose}>
              <LogOut size={22} aria-hidden="true" /> Salir
            </button>
          </div>
        </TableDialog>
      )}

      {open?.kind === 'log' && (
        <TableDialog title="Qué ha pasado" onClose={() => setOpen(null)}>
          {state.log.length === 0 ? (
            <p className="table-empty">Nada todavía.</p>
          ) : (
            <ol className="table-log">
              {state.log.map((line) => (
                <li key={`${line.key}-${line.at}`}>{line.text}</li>
              ))}
            </ol>
          )}
          <button type="button" className="table-btn is-main" onClick={() => setOpen(null)}>
            Listo
          </button>
        </TableDialog>
      )}

      {open?.kind === 'winner' && (
        <TableDialog title="¿Quién gana?" onClose={() => setOpen(null)}>
          <div className="table-choices">
            {standing.map((id) => (
              <button
                key={id}
                type="button"
                className={`table-btn is-color-${ids.indexOf(id)}`}
                disabled={actions.busy}
                onClick={() => {
                  setOpen(null);
                  // Los demás caen a la vez: quedan empatados detrás.
                  void (duel ? wins(id) : fall(standing.filter((other) => other !== id)));
                }}
              >
                {nameOf(id)}
              </button>
            ))}
          </div>
        </TableDialog>
      )}
    </>
  );
}
