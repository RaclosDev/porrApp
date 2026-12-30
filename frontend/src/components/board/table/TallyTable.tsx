import { Hand, LogOut, Undo2 } from 'lucide-react';
import { useState } from 'react';
import SideFaces from '../sheet/SideFaces';
import TableDialog from './TableDialog';
import type { TableProps } from './TableMode';
import type { TallyTool } from './tableTools';
import { useTableState } from './useTableState';

/** Una piedra vale uno y un amarraco cinco. */
function Stones({ total }: { total: number }) {
  return (
    <span className="tally-stones" aria-hidden="true">
      <span>
        {Array.from({ length: Math.floor(total / 5) }, (_, index) => (
          <i key={index} className="is-five" />
        ))}
      </span>
      <span>
        {Array.from({ length: total % 5 }, (_, index) => (
          <i key={index} />
        ))}
      </span>
    </span>
  );
}

/**
 * Tanteo de dos bandos hasta cerrar el juego: lo lleva una persona, con los tantos de cada lance según salen. Al
 * llegar, el juego entero se guarda como un solo apunte.
 */
export default function TallyTable({
  match,
  label,
  actions,
  onClose,
  tool,
}: TableProps & { tool: TallyTool }) {
  const target = match.rules.setPoints!;
  const already = (id: number) =>
    match.state.sides.find((side) => side.sideId === id)?.current ?? 0;
  const table = useTableState<{ totals: Record<number, number>; hand: number; going?: string }>(
    `${match.id}:${match.entries.length}`,
    () => ({
      totals: Object.fromEntries(match.sides.map((side) => [side.id, already(side.id)])),
      hand: match.entries.length,
    }),
  );
  const { totals, hand, going } = table.now;
  const [instant, setInstant] = useState(false);
  // Alrededor de la mesa las parejas van intercaladas.
  const around = Array.from(
    { length: Math.max(...match.sides.map((side) => side.playerIds.length)) },
    (_, seat) => match.sides.map((side) => side.playerNames[seat]),
  )
    .flat()
    .filter(Boolean);
  const best = [...match.sides].sort((a, b) => totals[b.id] - totals[a.id])[0];
  const gap = Math.abs(totals[match.sides[0].id] - totals[match.sides[1].id]);
  const closed =
    !match.state.finished &&
    totals[best.id] >= target &&
    gap >= (tool.byTwo ? 2 : 1) &&
    going !== JSON.stringify(totals);

  // Recién empezado el juego, deshacer recupera el que se acaba de apuntar.
  const back = table.canUndo ? undefined : match.entries[match.entries.length - 1];

  const add = (id: number, amount: number) =>
    table.change((now) => ({
      ...now,
      totals: { ...now.totals, [id]: Math.max(0, now.totals[id] + amount) },
    }));
  const save = (winner?: number) =>
    actions.add(
      match.sides.map((side) => ({
        sideId: side.id,
        points: winner === undefined ? totals[side.id] - already(side.id) : 0,
        won: side.id === winner,
        extras: null,
      })),
      match.entries.length,
    );

  return (
    <>
      <div className="tally">
        <header className="tally-bar">
          <button type="button" aria-label="Salir" onClick={onClose}>
            <LogOut size={22} aria-hidden="true" />
          </button>
          {tool.hand && around.length > 1 ? (
            <button
              type="button"
              className="tally-hand"
              aria-label={`Mano de ${around[hand % around.length]}: pasar a la siguiente`}
              onClick={() => table.change((now) => ({ ...now, hand: now.hand + 1 }))}
            >
              <Hand size={18} aria-hidden="true" /> {around[hand % around.length]} es mano
            </button>
          ) : (
            <span className="tally-hand">
              {match.gameName} a {target}
            </span>
          )}
          <button
            type="button"
            aria-label="Deshacer"
            disabled={back ? actions.busy : !table.canUndo}
            onClick={() => (back ? void actions.remove(back.id) : table.undo())}
          >
            <Undo2 size={22} aria-hidden="true" />
          </button>
        </header>
        <div className="tally-sides">
          {match.sides.map((side, index) => {
            const total = totals[side.id];
            const left = target - total;
            const won = match.state.sides.find((one) => one.sideId === side.id)?.wins ?? 0;
            return (
              <section
                key={side.id}
                className={`tally-side is-color-${index}`}
                aria-label={label(side)}
              >
                <p className="tally-name">
                  <SideFaces side={side} size={32} />
                  <span>{label(side)}</span>
                </p>
                <p className="tally-sets" aria-label={`${won} juegos ganados`}>
                  {Array.from({ length: match.rules.target ?? 1 }, (_, set) => (
                    <i key={set} className={set < won ? 'is-won' : undefined} />
                  ))}
                </p>
                <button
                  type="button"
                  className="tally-total"
                  aria-label={`${label(side)}: ${total}. Sumar ${tool.steps[0]}`}
                  onClick={() => add(side.id, tool.steps[0])}
                >
                  <strong>{total}</strong>
                  {tool.stones && <Stones total={total} />}
                  {left > 0 && left <= Math.max(5, target / 8) && <small>A falta de {left}</small>}
                </button>
                <div className="tally-keys">
                  {tool.steps.map((step) => (
                    <button
                      key={step}
                      type="button"
                      aria-label={`${label(side)}: sumar ${step}`}
                      onClick={() => add(side.id, step)}
                    >
                      +{step}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="is-less"
                    aria-label={`${label(side)}: quitar 1`}
                    onClick={() => add(side.id, -1)}
                  >
                    −1
                  </button>
                </div>
              </section>
            );
          })}
        </div>
        {tool.instant && (
          <button
            type="button"
            className="table-btn tally-instant"
            disabled={actions.busy}
            onClick={() => setInstant(true)}
          >
            {tool.instant}
          </button>
        )}
      </div>

      {instant && (
        <TableDialog title={`${tool.instant}: ¿quién lo gana?`} onClose={() => setInstant(false)}>
          <div className="table-choices">
            {match.sides.map((side, index) => (
              <button
                key={side.id}
                type="button"
                className={`table-btn is-color-${index}`}
                onClick={() => {
                  setInstant(false);
                  void save(side.id);
                }}
              >
                {label(side)}
              </button>
            ))}
          </div>
        </TableDialog>
      )}
      {closed && (
        <TableDialog title={`Juego para ${label(best)}`}>
          <div className="table-choices">
            <button
              type="button"
              className="table-btn is-main"
              disabled={actions.busy}
              onClick={() => void save()}
            >
              Apuntar
            </button>
            <button
              type="button"
              className="table-btn"
              onClick={() => table.change((now) => ({ ...now, going: JSON.stringify(now.totals) }))}
            >
              Seguir
            </button>
          </div>
        </TableDialog>
      )}
    </>
  );
}
