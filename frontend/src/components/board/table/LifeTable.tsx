import {
  ArrowLeftRight,
  Dices,
  History,
  LogOut,
  Menu,
  RotateCcw,
  Trophy,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePortrait } from './usePortrait';
import LifeDetails, { type Rival } from './LifeDetails';
import LifeSeatPanel from './LifeSeatPanel';
import {
  type LifeState,
  changeCounter,
  changeLife,
  footprint,
  hitBy,
  hitRivals,
  markFall,
  newGame,
  outBy,
  spare,
  startWith,
  togglePartners,
} from './lifeGame';
import TableDialog from './TableDialog';
import type { TableProps } from './TableMode';
import { seating, type LifeTool, type Turn } from './tableTools';
import { useTableState } from './useTableState';

type Open = { kind: 'seat'; id: number; turn: Turn } | { kind: 'menu' | 'log' | 'winner' } | null;

const SPIN_STEP_MS = 90;
/** Quien llega a cero no cae mientras se siguen tocando vidas: puede que caiga alguien más a la vez. */
const SETTLE_MS = 2000;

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
  const setup = useTableState<{ order: number[]; start: number; own: Record<number, number> }>(
    `${match.id}:setup`,
    () => ({ order: ids, start: tool.start, own: {} }),
  );
  const { order, start, own } = setup.now;
  // En un duelo, cada partida del mejor de tres empieza de cero, y con lo mismo cada uno.
  const table = useTableState(`${match.id}:${duel ? match.entries.length : 'all'}`, () =>
    newGame(ids, (id) => own[id] ?? start),
  );
  const state = table.now;
  const [open, setOpen] = useState<Open>(null);
  const [swapping, setSwapping] = useState<number[] | null>(null);
  const [spinning, setSpinning] = useState<number | null>(null);
  const spin = useRef(0);
  useEffect(() => () => window.clearInterval(spin.current), []);
  const portrait = usePortrait();
  // Se da por acabada una partida con marcador.
  const [closing, setClosing] = useState(false);
  const [leaving, setLeaving] = useState<number | null>(null);
  const [moving, setMoving] = useState(false);
  const settle = useRef(0);
  useEffect(() => () => window.clearTimeout(settle.current), []);
  /** Un cambio de vidas o contadores: hasta que la mesa se queda quieta no se pregunta quién cae. */
  const play = (next: (now: LifeState) => LifeState) => {
    table.change(next);
    setMoving(true);
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => setMoving(false), SETTLE_MS);
  };

  const nameOf = (id: number) => {
    const side = match.sides.find((one) => one.id === id);
    return side ? label(side) : '?';
  };
  const serverSide = (id: number) => match.state.sides.find((side) => side.sideId === id);
  const isOut = (id: number) => !duel && !!serverSide(id)?.eliminated;
  const standing = ids.filter((id) => !isOut(id));
  const lastEntry = match.entries[match.entries.length - 1];
  // Todos los que están para caer, también a quien se dejó seguir; `falling`, los que aún no se han preguntado.
  const down = standing.filter((id) => outBy(state.seats[id], tool));
  const falling = match.state.finished
    ? []
    : down.filter((id) => state.seats[id].spared !== footprint(state.seats[id]));
  const reached =
    tool.goal !== undefined && !match.state.finished
      ? ids.find(
          (id) =>
            state.seats[id].life >= tool.goal! &&
            state.seats[id].spared !== footprint(state.seats[id]),
        )
      : undefined;

  // En un mejor de tres, la siguiente la empieza quien ha perdido.
  const loser =
    duel && lastEntry?.values.some((value) => value.won)
      ? lastEntry.values.find((value) => !value.won)?.sideId
      : undefined;
  const starter = state.starter ?? loser;
  const choosing = state.log.length === 0;

  const wins = (winner: number | null) =>
    actions.add(
      ids.map((id) => ({
        sideId: id,
        // Con marcador, manda el marcador: gana quien más tiene.
        ...(tool.score ? { points: state.seats[id].life } : winner === null ? { points: 0 } : {}),
        won: !tool.score && id === winner,
        extras: null,
      })),
      match.entries.length,
    );
  const fall = async (fallen: number[]) => {
    const entries = match.entries.length + 1;
    const saved = await actions.add(
      ids.map((id) => ({
        sideId: id,
        points: standing.includes(id) && !fallen.includes(id) ? 1 : 0,
        won: false,
        extras: null,
      })),
      match.entries.length,
    );
    if (saved)
      table.change((now) => markFall(now, fallen, fallen.map(nameOf).join(' y '), entries));
  };
  const restart = (all?: number) => {
    const next = all === undefined ? { start, own } : { start: all, own: {} };
    setup.change((now) => ({ ...now, ...next }));
    table.change((now) =>
      newGame(
        ids,
        (id) => (next.own as Record<number, number>)[id] ?? next.start,
        now.starter,
        now,
      ),
    );
    setOpen(null);
  };

  // Recién empezada la siguiente, deshacer recupera la que se acaba de apuntar.
  const back = duel && !table.canUndo ? lastEntry : undefined;
  const undo = async () => {
    if (back) return void actions.remove(back.id);
    // Lo último ha sido una caída: vuelve a la mesa quien cayó.
    const fell = state.fell !== undefined && state.fell !== table.before?.fell;
    if (fell && lastEntry && state.fell === match.entries.length) {
      if (!(await actions.remove(lastEntry.id))) return;
    }
    table.undo();
  };

  /** Lo que se pregunta antes de apuntar nada, y qué se puede contestar. */
  const other = (id: number) => ids.find((one) => one !== id)!;
  const ask = (() => {
    const winner = (id: number, label = 'Apuntar') => ({ label, run: () => void wins(id) });
    if (closing) {
      const [first, second] = [...ids].sort((a, b) => state.seats[b].life - state.seats[a].life);
      const score = `${state.seats[first].life}-${state.seats[second].life}`;
      const draw = state.seats[first].life === state.seats[second].life;
      return {
        title: draw ? `Empate a ${state.seats[first].life}` : `Gana ${nameOf(first)}, ${score}`,
        answers: [{ label: 'Apuntar', run: () => void wins(null) }],
        who: [],
      };
    }
    if (leaving !== null) {
      return duel
        ? { title: `Gana ${nameOf(other(leaving))}`, answers: [winner(other(leaving))], who: [] }
        : {
            title: `Se va ${nameOf(leaving)}`,
            answers: [{ label: 'Fuera', run: () => void fall([leaving]) }],
            who: [],
          };
    }
    if (moving || open) return null;
    if (reached !== undefined) {
      return { title: `Gana ${nameOf(reached)}`, answers: [winner(reached)], who: [reached] };
    }
    if (falling.length === 0) return null;
    if (duel && down.length > 1) {
      return {
        title: 'Caéis los dos',
        answers: [
          match.rules.target
            ? { label: 'Repetir', run: () => restart() }
            : { label: 'Empate', run: () => void wins(null) },
          ...ids.map((id) => winner(id, `Gana ${nameOf(id)}`)),
        ],
        who: down,
      };
    }
    if (duel) {
      const left = other(falling[0]);
      return { title: `Gana ${nameOf(left)}`, answers: [winner(left)], who: falling };
    }
    return {
      title:
        down.length > 1
          ? `Caen ${down.map(nameOf).join(' y ')}`
          : `${nameOf(down[0])}: ${outBy(state.seats[down[0]], tool)!.toLowerCase()}`,
      answers: [
        { label: 'Fuera', run: () => void fall(down) },
        // A alguien de los caídos se le dejó seguir antes: puede que ahora también.
        ...(down.length > falling.length
          ? [{ label: `Solo ${falling.map(nameOf).join(' y ')}`, run: () => void fall(falling) }]
          : []),
      ],
      who: down,
    };
  })();

  const whoStarts = () => {
    setOpen(null);
    const chosen = anyOf(standing);
    const choose = () => table.change((now) => ({ ...now, starter: chosen }));
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return choose();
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
      choose();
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
                  starts={starter === id && spinning === null}
                  choose={tool.own && choosing && match.entries.length === 0}
                  monarch={state.monarch === id}
                  out={isOut(id) ? (serverSide(id)?.placement ?? null) : undefined}
                  lit={spinning === id}
                  picking={
                    swapping
                      ? { chosen: swapping.includes(id), onPick: () => pickSeat(id) }
                      : undefined
                  }
                  onLife={(delta) => play((now) => changeLife(now, id, delta, nameOf(id), tool))}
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
            disabled={actions.busy || (!back && !table.canUndo)}
            onClick={() => void undo()}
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
          title={
            isOut(details.id)
              ? nameOf(details.id)
              : `${nameOf(details.id)} · ${state.seats[details.id].life}`
          }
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
                  !lastEntry ||
                  match.entries
                    .slice(0, -1)
                    .some(
                      (entry) => !entry.values.find((value) => value.sideId === details.id)?.points,
                    )
                }
                onClick={() => {
                  setOpen(null);
                  table.change((now) => spare(now, [details.id]));
                  void actions.remove(lastEntry.id);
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
              choosing={choosing}
              onStart={(life) => {
                setup.change((now) => ({ ...now, own: { ...now.own, [details.id]: life } }));
                table.change((now) => startWith(now, details.id, life));
              }}
              onLife={(delta) =>
                play((now) => changeLife(now, details.id, delta, nameOf(details.id), tool))
              }
              onHit={(key, delta) =>
                play((now) => hitBy(now, details.id, key, delta, nameOf(details.id)))
              }
              onCounter={(counter, delta) =>
                play((now) => changeCounter(now, details.id, counter, delta, nameOf(details.id)))
              }
              onRivals={(drain) =>
                play((now) =>
                  hitRivals(
                    now,
                    details.id,
                    standing.filter((id) => id !== details.id),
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
              onOut={() => {
                setOpen(null);
                setLeaving(details.id);
              }}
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

      {ask && (
        <TableDialog title={ask.title}>
          <div className="table-choices">
            {ask.answers.map(({ label: text, run }, index) => (
              <button
                key={text}
                type="button"
                className={`table-btn${index === 0 ? ' is-main' : ''}`}
                disabled={actions.busy}
                onClick={() => {
                  setLeaving(null);
                  setClosing(false);
                  run();
                }}
              >
                {text}
              </button>
            ))}
            <button
              type="button"
              className="table-btn"
              onClick={() => {
                setLeaving(null);
                setClosing(false);
                if (ask.who.length) table.change((now) => spare(now, ask.who));
              }}
            >
              Seguir
            </button>
          </div>
        </TableDialog>
      )}

      {open?.kind === 'menu' && (
        <TableDialog title={match.gameName} wide onClose={() => setOpen(null)}>
          {tool.starts.length > 1 && !tool.own && (
            <fieldset className="table-starts">
              <legend>Empezar de cero con</legend>
              {tool.starts.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  className="table-btn"
                  aria-pressed={amount === start}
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
            {(tool.own || tool.starts.length === 1) && (
              <button type="button" onClick={() => restart()}>
                <RotateCcw size={22} aria-hidden="true" /> Empezar de cero
              </button>
            )}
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
            <button
              type="button"
              onClick={() => {
                setOpen(tool.score ? null : { kind: 'winner' });
                setClosing(!!tool.score);
              }}
            >
              <Trophy size={22} aria-hidden="true" /> {tool.score ? 'Terminar' : 'Alguien gana ya'}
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
