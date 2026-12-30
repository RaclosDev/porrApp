import { Hand, LogOut, Undo2 } from 'lucide-react';
import { useState } from 'react';
import SideFaces from '../sheet/SideFaces';
import TableDialog from './TableDialog';
import type { TableProps } from './TableMode';
import NumberPad from './NumberPad';
import { aroundTable, type TallyTool } from './tableTools';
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
  const table = useTableState<{ totals: Record<number, number>; going?: boolean }>(
    `${match.id}:${match.entries.length}`,
    () => ({ totals: Object.fromEntries(match.sides.map((side) => [side.id, already(side.id)])) }),
  );
  const { totals, going } = table.now;
  // De quién es la mano o quién sacó primero sigue de un juego a otro.
  const setup = useTableState(`${match.id}:setup`, () => ({ hand: 0 }));
  const [instant, setInstant] = useState(false);
  const [typing, setTyping] = useState<number | null>(null);
  const around = aroundTable(match);
  const passHand = () => setup.change((now) => ({ hand: now.hand + 1 }));
  const best = [...match.sides].sort((a, b) => totals[b.id] - totals[a.id])[0];
  const gap = Math.abs(totals[match.sides[0].id] - totals[match.sides[1].id]);
  const reached =
    totals[best.id] >= target &&
    gap >= (tool.byTwo && totals[best.id] < (tool.cap ?? Infinity) ? 2 : 1);
  const both = !!tool.both && match.sides.every((side) => totals[side.id] >= target);
  const over = !match.state.finished && (reached || both);
  const unit = tool.unit ?? 'Juego';

  const played = totals[match.sides[0].id] + totals[match.sides[1].id];
  const even = 2 * (target - 1);
  const services = played < even ? Math.floor(played / 2) : target - 1 + played - even;
  const server = match.sides[(setup.now.hand + match.entries.length + services) % 2];
  const turn = tool.serve
    ? `Saca ${label(server)}`
    : tool.hand && around.length > 1
      ? `${around[setup.now.hand % around.length].name} es mano`
      : null;

  // Recién empezado el juego, deshacer recupera el que se acaba de apuntar.
  const back = table.canUndo ? undefined : match.entries[match.entries.length - 1];

  const add = (id: number, amount: number) =>
    table.change((now) => ({
      ...now,
      totals: { ...now.totals, [id]: Math.max(0, now.totals[id] + amount) },
    }));
  const save = async (winner?: number, counts?: string) => {
    const counted =
      counts && match.rules.fields?.some((field) => field.key === counts) ? { [counts]: 1 } : null;
    const saved = await actions.add(
      match.sides.map((side) => ({
        sideId: side.id,
        points: counts === undefined ? totals[side.id] - already(side.id) : 0,
        won: side.id === winner,
        extras: side.id === winner ? counted : null,
      })),
      match.entries.length,
    );
    if (saved && tool.hand) passHand();
  };
  const settle = (winner?: number, counts?: string) => {
    setInstant(false);
    void save(winner, counts);
  };

  return (
    <>
      <div className="tally">
        <header className="tally-bar">
          <button type="button" aria-label="Salir" onClick={onClose}>
            <LogOut size={22} aria-hidden="true" />
          </button>
          {turn ? (
            <button
              type="button"
              className="tally-hand"
              aria-label={`${turn}: pasar al siguiente`}
              onClick={passHand}
            >
              <Hand size={18} aria-hidden="true" /> {turn}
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
            const rival = match.sides.find((one) => one !== side)!;
            const left = (tool.byTwo ? Math.max(target, totals[rival.id] + 2) : target) - total;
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
                <p className="tally-sets" aria-label={`${won} ganados`}>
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
                  {left > 0 && left <= Math.max(tool.byTwo ? 1 : 5, target / 8) && (
                    <small>A falta de {left}</small>
                  )}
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
                  {tool.typed ? (
                    <button
                      type="button"
                      className="is-less"
                      aria-label={`${label(side)}: otra cantidad`}
                      onClick={() => setTyping(side.id)}
                    >
                      Otra
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="is-less"
                      aria-label={`${label(side)}: quitar 1`}
                      onClick={() => add(side.id, -1)}
                    >
                      −1
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
        {over && going ? (
          <button
            type="button"
            className="table-btn is-main tally-instant"
            onClick={() => table.change((now) => ({ ...now, going: false }))}
          >
            Cerrar {unit.toLowerCase()}
          </button>
        ) : (
          tool.instant && (
            <button
              type="button"
              className="table-btn tally-instant"
              disabled={actions.busy}
              onClick={() => setInstant(true)}
            >
              {tool.instant.label}
            </button>
          )
        )}
      </div>

      {typing !== null && (
        <TableDialog
          title={label(match.sides.find((side) => side.id === typing)!)}
          onClose={() => setTyping(null)}
        >
          <NumberPad
            uses={[
              { label: 'Sumar', sign: 1 },
              { label: 'Quitar', sign: -1 },
            ].map(({ label: text, sign }) => ({
              label: text,
              onUse: (amount) => {
                add(typing, sign * amount);
                setTyping(null);
              },
            }))}
          />
        </TableDialog>
      )}
      {instant && (
        <TableDialog
          title={`${tool.instant!.label}: ¿quién lo gana?`}
          onClose={() => setInstant(false)}
        >
          <div className="table-choices">
            {match.sides.map((side, index) => (
              <button
                key={side.id}
                type="button"
                className={`table-btn is-color-${index}`}
                onClick={() => settle(side.id, tool.instant!.counts ?? '')}
              >
                {label(side)}
              </button>
            ))}
          </div>
        </TableDialog>
      )}
      {over && !going && typing === null && (
        <TableDialog
          title={both ? 'Los dos habéis llegado: ¿quién gana?' : `${unit} para ${label(best)}`}
        >
          <div className="table-choices">
            {(both ? match.sides : [best]).map((side) => (
              <button
                key={side.id}
                type="button"
                className={`table-btn ${both ? `is-color-${match.sides.indexOf(side)}` : 'is-main'}`}
                disabled={actions.busy}
                onClick={() => settle(both ? side.id : undefined)}
              >
                {both ? label(side) : 'Apuntar'}
              </button>
            ))}
            <button
              type="button"
              className="table-btn"
              onClick={() => table.change((now) => ({ ...now, going: true }))}
            >
              Seguir sumando
            </button>
            {table.canUndo && (
              <button type="button" className="table-btn" onClick={table.undo}>
                Quitar lo último
              </button>
            )}
          </div>
        </TableDialog>
      )}
    </>
  );
}
