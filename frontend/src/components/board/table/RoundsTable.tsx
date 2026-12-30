import { Delete, List, LogOut } from 'lucide-react';
import { useState } from 'react';
import AnimatedNumber from '../../AnimatedNumber';
import Crown from '../sheet/Crown';
import { aheadIn } from '../sheet/PadSeat';
import SideFaces from '../sheet/SideFaces';
import { parseWhole } from '../sheet/entryValues';
import TableDialog from './TableDialog';
import type { TableProps } from './TableMode';
import type { RoundsTool } from './tableTools';
import { useTableState } from './useTableState';

const MAX_DIGITS = 5;

/** La libreta: los puntos de la ronda con teclado propio, los totales al lado y quién reparte. */
export default function RoundsTable({
  match,
  label,
  actions,
  onClose,
  tool,
}: TableProps & { tool: RoundsTool }) {
  const stateOf = (id: number) => match.state.sides.find((side) => side.sideId === id);
  const alive = match.sides.filter((side) => !stateOf(side.id)?.eliminated);
  const { rules } = match;
  const countdown = rules.mode === 'COUNTDOWN';
  const table = useTableState<Record<number, string>>(
    `${match.id}:${match.entries.length}`,
    () => ({}),
  );
  const written = table.now;
  const [active, setActive] = useState(0);
  const [round, setRound] = useState(match.entries.length);
  const [listed, setListed] = useState(false);
  if (round !== match.entries.length) {
    setRound(match.entries.length);
    setActive(0);
  }
  const at = Math.min(active, alive.length - 1);
  const current = alive[at];
  const ahead = aheadIn(match);
  const any = alive.some((side) => parseWhole(written[side.id]) !== null);
  const dealer = match.sides[match.entries.length % match.sides.length];

  const write = (next: (text: string) => string) =>
    table.change((now) => ({ ...now, [current.id]: next(now[current.id] ?? '') }));
  const digit = (key: string) =>
    write((text) =>
      text.replace('-', '').length >= MAX_DIGITS ? text : `${text === '0' ? '' : text}${key}`,
    );
  const save = () =>
    actions.add(
      match.sides.map((side) => ({
        sideId: side.id,
        points: parseWhole(written[side.id]) ?? 0,
        won: false,
        extras: null,
      })),
      match.entries.length,
    );
  const shown = (id: number) => {
    const side = stateOf(id);
    return countdown ? (side?.toTarget ?? 0) : (side?.total ?? 0);
  };
  const last = at === alive.length - 1;
  const roundText = `Ronda ${match.entries.length + 1}${rules.rounds ? ` de ${rules.rounds}` : ''}`;
  return (
    <>
      <div className="rounds">
        <header className="tally-bar">
          <button type="button" aria-label="Salir" onClick={onClose}>
            <LogOut size={22} aria-hidden="true" />
          </button>
          <span className="tally-hand">
            {roundText}
            {!countdown && dealer && <small>Reparte {label(dealer)}</small>}
          </span>
          <button
            type="button"
            aria-label="Rondas anteriores"
            disabled={match.entries.length === 0}
            onClick={() => setListed(true)}
          >
            <List size={22} aria-hidden="true" />
          </button>
        </header>
        <ul className={`rounds-list${match.sides.length > 5 ? ' is-many' : ''}`}>
          {match.sides.map((side) => {
            const out = !!stateOf(side.id)?.eliminated;
            const left = stateOf(side.id)?.toTarget;
            return (
              <li key={side.id}>
                <button
                  type="button"
                  className={side.id === current?.id ? 'is-active' : undefined}
                  aria-pressed={side.id === current?.id}
                  disabled={out}
                  onClick={() => setActive(alive.indexOf(side))}
                >
                  <span className="rounds-face">
                    {ahead.includes(side.id) && <Crown />}
                    <SideFaces side={side} size={36} />
                  </span>
                  <span className="rounds-name">
                    <span>{label(side)}</span>
                    <small>
                      {out ? (
                        'Fuera'
                      ) : (
                        <>
                          <AnimatedNumber value={shown(side.id)} />
                          {!countdown && left != null && left > 0 && ` · a ${left}`}
                        </>
                      )}
                    </small>
                  </span>
                  <strong className={written[side.id] ? undefined : 'is-empty'}>
                    {(written[side.id] || '0').replace('-', '−')}
                  </strong>
                </button>
              </li>
            );
          })}
        </ul>
        <div
          className="rounds-pad"
          role="group"
          aria-label={current && `Puntos de ${label(current)}`}
        >
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => (
            <button key={key} type="button" onClick={() => digit(key)}>
              {key}
            </button>
          ))}
          <button
            type="button"
            aria-label={tool.shortcut ? `Cierra con ${tool.shortcut}` : 'Cambiar el signo'}
            disabled={countdown}
            onClick={() =>
              write((text) =>
                tool.shortcut
                  ? String(tool.shortcut)
                  : text.startsWith('-')
                    ? text.slice(1)
                    : `-${text}`,
              )
            }
          >
            {tool.shortcut ? `−${-tool.shortcut}` : '±'}
          </button>
          <button type="button" onClick={() => digit('0')}>
            0
          </button>
          <button
            type="button"
            aria-label="Borrar"
            onClick={() => write((text) => text.slice(0, -1))}
          >
            <Delete size={26} aria-hidden="true" />
          </button>
        </div>
        <div className="rounds-actions">
          <button
            type="button"
            className={`table-btn${last ? '' : ' is-main'}`}
            onClick={() => setActive((at + 1) % alive.length)}
          >
            Siguiente
          </button>
          <button
            type="button"
            className={`table-btn${last ? ' is-main' : ''}`}
            disabled={actions.busy || !any}
            onClick={() => void save()}
          >
            Apuntar ronda
          </button>
        </div>
      </div>
      {listed && (
        <TableDialog title="Rondas" onClose={() => setListed(false)}>
          <div className="rounds-history">
            <table>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Ronda</span>
                  </th>
                  {match.sides.map((side) => (
                    <th key={side.id} scope="col">
                      {label(side)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {match.entries.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">{entry.number}</th>
                    {match.sides.map((side) => (
                      <td key={side.id}>
                        {entry.values.find((value) => value.sideId === side.id)?.points ?? 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-choices">
            <button
              type="button"
              className="table-btn"
              disabled={actions.busy}
              onClick={() => {
                setListed(false);
                void actions.remove(match.entries[match.entries.length - 1].id);
              }}
            >
              Borrar la última
            </button>
            <button type="button" className="table-btn is-main" onClick={() => setListed(false)}>
              Listo
            </button>
          </div>
        </TableDialog>
      )}
    </>
  );
}
