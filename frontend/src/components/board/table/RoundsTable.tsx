import { Delete, List, LogOut, Timer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BoardEntry, BoardSide } from '../../../services/endpoints/board';
import AnimatedNumber from '../../AnimatedNumber';
import Crown from '../sheet/Crown';
import { aheadIn } from '../sheet/PadSeat';
import SideFaces from '../sheet/SideFaces';
import { parseWhole } from '../sheet/entryValues';
import RoundsHistory from './RoundsHistory';
import TableDialog from './TableDialog';
import TurnTimer from './TurnTimer';
import type { TableProps } from './TableMode';
import { aroundTable, type RoundsTool } from './tableTools';
import { useTableState } from './useTableState';

const MAX_DIGITS = 5;

/** La libreta: los puntos de la ronda con teclado propio, los totales al lado y quién reparte. */
export default function RoundsTable({
  match,
  label,
  actions,
  onClose,
  onFinish,
  tool,
}: TableProps & { tool: RoundsTool }) {
  const stateOf = (id: number) => match.state.sides.find((side) => side.sideId === id);
  // Corrigiendo una ronda de antes, su número; si no, se escribe la siguiente.
  const [fixing, setFixing] = useState<BoardEntry | null>(null);
  const alive = match.sides.filter((side) => fixing || !stateOf(side.id)?.eliminated);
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
    setFixing(null);
  }
  const at = Math.min(active, alive.length - 1);
  const current = alive[at];
  const ahead = aheadIn(match);
  const any = alive.some((side) => parseWhole(written[side.id]) !== null);
  const missing = alive.filter((side) => parseWhole(written[side.id]) === null);
  const [asking, setAsking] = useState(false);

  // Reparte uno distinto cada ronda, saltando a quien ya está fuera; tocándolo pasa al siguiente.
  const setup = useTableState(`${match.id}:setup`, () => ({ dealer: 0 }));
  const around = aroundTable(match);
  const turn = match.entries.length + setup.now.dealer;
  const dealer = tool.deals
    ? around
        .map((_, step) => around[(turn + step) % around.length])
        .find((player) => !stateOf(player.sideId)?.eliminated)
    : undefined;

  // Con mucha gente, quien se está escribiendo queda siempre a la vista.
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);

  const write = (next: (text: string) => string) =>
    table.change((now) => ({ ...now, [current.id]: next(now[current.id] ?? '') }));
  const digit = (key: string) =>
    write((text) =>
      text.replace('-', '').length >= MAX_DIGITS
        ? text
        : // Tras un atajo (el −10), una cifra empieza otra cantidad: no la alarga.
          `${text === '0' || tool.shortcuts?.includes(Number(text)) ? '' : text}${key}`,
    );
  const [timing, setTiming] = useState(false);
  const [winning, setWinning] = useState(false);
  // Quien se ha pasado puede reengancharse con los puntos de quien más lleva.
  const [back, setBack] = useState<BoardSide | null>(null);
  const highest = Math.max(
    ...match.sides
      .filter((side) => !stateOf(side.id)?.eliminated)
      .map((side) => stateOf(side.id)?.total ?? 0),
  );
  const rejoin = async (id: number) => {
    setBack(null);
    const saved = await actions.add(
      match.sides.map((side) => ({
        sideId: side.id,
        points: side.id === id ? highest - (stateOf(id)?.total ?? 0) : 0,
        won: false,
        extras: null,
      })),
      match.entries.length,
    );
    // No es una mano: reparte quien iba a repartir.
    if (saved) setup.change((now) => ({ dealer: now.dealer + around.length - 1 }));
  };
  // Al Rummikub, el único sin puntos ha cerrado: suma lo que les queda a los demás.
  const closer = tool.owed && !fixing && missing.length === 1 ? missing[0] : undefined;
  const owed = alive.reduce((sum, side) => sum + Math.abs(parseWhole(written[side.id]) ?? 0), 0);
  const save = async () => {
    setAsking(false);
    if (closer) {
      return void actions.add(
        match.sides.map((side) => ({
          sideId: side.id,
          points: side === closer ? owed : -Math.abs(parseWhole(written[side.id]) ?? 0),
          won: false,
          extras: null,
        })),
        match.entries.length,
      );
    }
    const values = match.sides.map((side) => ({
      ...(fixing?.values.find((value) => value.sideId === side.id) ?? { won: false, extras: null }),
      sideId: side.id,
      points: parseWhole(written[side.id]) ?? 0,
    }));
    if (!fixing) return void actions.add(values, match.entries.length);
    if (await actions.edit(fixing.id, values)) leaveFix();
  };
  const fix = (entry: BoardEntry) => {
    setListed(false);
    setFixing(entry);
    setActive(0);
    table.change(() =>
      Object.fromEntries(entry.values.map((value) => [value.sideId, String(value.points ?? 0)])),
    );
  };
  const leaveFix = () => {
    setFixing(null);
    table.change(() => ({}));
  };
  const shown = (id: number) => {
    const side = stateOf(id);
    return countdown ? (side?.toTarget ?? 0) : (side?.total ?? 0);
  };
  // Cuenta atrás: lo que le quedaría con lo escrito; al llegar a cero la ronda acaba ahí.
  const leftFor = (id: number) =>
    countdown ? (stateOf(id)?.toTarget ?? 0) - (parseWhole(written[id]) ?? 0) : null;
  const closes = countdown && !!current && leftFor(current.id) === 0;
  const last = at === alive.length - 1 || closes;
  const unit = tool.unit ?? 'Ronda';
  const contract = tool.names?.[match.entries.length];
  const roundText = fixing
    ? `Corrigiendo la ${fixing.number}`
    : `${unit} ${match.entries.length + 1}${rules.rounds ? ` de ${rules.rounds}` : ''}`;
  return (
    <>
      <div className="rounds">
        <header className="tally-bar">
          <button
            type="button"
            aria-label={fixing ? 'Dejar de corregir' : 'Salir'}
            onClick={fixing ? leaveFix : onClose}
          >
            <LogOut size={22} aria-hidden="true" />
          </button>
          {dealer && !fixing ? (
            <button
              type="button"
              className="tally-hand"
              aria-label={`${roundText}. Reparte ${dealer.name}: pasar al siguiente`}
              onClick={() => setup.change((now) => ({ dealer: now.dealer + 1 }))}
            >
              {contract ?? roundText}
              <small>
                {contract && `${roundText} · `}Reparte {dealer.name}
              </small>
            </button>
          ) : (
            <span className="tally-hand">{roundText}</span>
          )}
          <button
            type="button"
            aria-label="Rondas anteriores"
            disabled={match.entries.length === 0}
            onClick={() => setListed(true)}
          >
            <List size={22} aria-hidden="true" />
          </button>
        </header>
        <ul ref={list} className={`rounds-list${match.sides.length > 5 ? ' is-many' : ''}`}>
          {match.sides.map((side) => {
            const out = !fixing && !!stateOf(side.id)?.eliminated;
            const left = stateOf(side.id)?.toTarget;
            return (
              <li key={side.id}>
                <button
                  type="button"
                  className={side.id === current?.id ? 'is-active' : undefined}
                  aria-pressed={side.id === current?.id}
                  disabled={out && !tool.rejoin}
                  onClick={() => (out ? setBack(side) : setActive(alive.indexOf(side)))}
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
                      ) : (leftFor(side.id) ?? 0) < 0 ? (
                        'Se pasa: no cuenta'
                      ) : (
                        <>
                          {countdown && 'Le quedan '}
                          <AnimatedNumber value={leftFor(side.id) ?? shown(side.id)} />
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
        {tool.timer && !fixing && current && (
          <button type="button" className="table-btn rounds-timer" onClick={() => setTiming(true)}>
            <Timer size={20} aria-hidden="true" /> Turno de {label(current)}
          </button>
        )}
        {tool.shortcuts && (
          <div className="rounds-shortcuts">
            {tool.shortcuts.map((points) => (
              <button key={points} type="button" onClick={() => write(() => String(points))}>
                −{-points}
              </button>
            ))}
            {tool.wins && match.entries.length > 0 && (
              <button type="button" onClick={() => setWinning(true)}>
                {tool.wins}
              </button>
            )}
          </div>
        )}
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
            aria-label="Cambiar el signo"
            disabled={countdown}
            onClick={() => write((text) => (text.startsWith('-') ? text.slice(1) : `-${text}`))}
          >
            ±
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
            onClick={() => (missing.length && !closes ? setAsking(true) : void save())}
          >
            {fixing
              ? 'Guardar'
              : closes
                ? `Cierra ${label(current)}`
                : `Apuntar ${unit.toLowerCase()}`}
          </button>
        </div>
      </div>
      {asking && (
        <TableDialog
          title={
            closer
              ? `${label(closer)} cierra y suma ${owed}`
              : `Sin puntos: ${missing.map(label).join(', ')}`
          }
          onClose={() => setAsking(false)}
        >
          <div className="table-choices">
            <button type="button" className="table-btn is-main" onClick={() => void save()}>
              {closer ? 'Apuntar' : 'Cuentan 0'}
            </button>
            <button
              type="button"
              className="table-btn"
              onClick={() => {
                setAsking(false);
                setActive(alive.indexOf(missing[0]));
              }}
            >
              Ponérselos
            </button>
          </div>
        </TableDialog>
      )}
      {listed && (
        <RoundsHistory
          match={match}
          label={label}
          actions={actions}
          onClose={() => setListed(false)}
          onFinish={onFinish}
          onFix={fix}
        />
      )}
      {timing && current && tool.timer && (
        <TurnTimer
          seconds={tool.timer}
          name={label(current)}
          onClose={() => setTiming(false)}
          onDone={(hits) => {
            setTiming(false);
            write((text) => String((parseWhole(text) ?? 0) + hits));
            setActive((at + 1) % alive.length);
          }}
        />
      )}
      {back && (
        <TableDialog title={`${label(back)} está fuera`} onClose={() => setBack(null)}>
          <div className="table-choices">
            <button
              type="button"
              className="table-btn is-main"
              disabled={actions.busy}
              onClick={() => void rejoin(back.id)}
            >
              Vuelve con {highest}
            </button>
            <button type="button" className="table-btn" onClick={() => setBack(null)}>
              Sigue fuera
            </button>
          </div>
        </TableDialog>
      )}
      {winning && (
        <TableDialog title={`${tool.wins}: ¿quién gana?`} onClose={() => setWinning(false)}>
          <div className="table-choices">
            {alive.map((side) => (
              <button
                key={side.id}
                type="button"
                className="table-btn"
                disabled={actions.busy}
                onClick={() => {
                  setWinning(false);
                  void actions.settle(side.id);
                }}
              >
                {label(side)}
              </button>
            ))}
          </div>
        </TableDialog>
      )}
    </>
  );
}
