import { Menu, Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import TableDialog from './TableDialog';
import type { TableProps } from './TableMode';
import { useTableState } from './useTableState';

/** Minutos de cada uno y segundos que se ganan en cada jugada. */
const PACES: [number, number][] = [
  [3, 2],
  [5, 0],
  [10, 0],
  [15, 10],
  [30, 0],
  [60, 0],
];
const LOW_MS = 20_000;

const clock = () => Date.now();

interface Clock {
  pace: [number, number];
  left: number[];
  turn: number | null;
}

const fresh = (pace: [number, number]): Clock => ({
  pace,
  left: [pace[0] * 60_000, pace[0] * 60_000],
  turn: null,
});

const shown = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Reloj de dos: quien mueve toca su lado y corre el del otro. */
export default function ClockTable({ match, label, actions, onClose }: TableProps) {
  const table = useTableState(`${match.id}:clock`, () => fresh([10, 0]));
  const { pace, left, turn } = table.now;
  const { change } = table;
  // Desde cuándo corre; al volver a abrir la app, el reloj espera en pausa.
  const [since, setSince] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [open, setOpen] = useState<'menu' | 'flag' | null>(null);
  const running = since !== null && turn !== null;
  const remaining = (seat: number, at = now) =>
    Math.max(0, left[seat] - (running && seat === turn ? Math.max(0, at - since) : 0));

  useEffect(() => {
    if (since === null || turn === null) return;
    const tick = window.setInterval(() => {
      const at = clock();
      setNow(at);
      if (at - since < left[turn]) return;
      change((state) => ({
        ...state,
        left: state.left.map((ms, seat) => (seat === turn ? 0 : ms)),
      }));
      setSince(null);
      setOpen('flag');
      navigator.vibrate?.([200, 100, 200]);
    }, 100);
    return () => window.clearInterval(tick);
  }, [since, turn, left, change]);

  const settle = (at: number, extra = 0) =>
    left.map((_, seat) => remaining(seat, at) + (seat === turn ? extra : 0));
  const press = (seat: number) => {
    if (left.some((ms) => ms === 0)) return;
    const at = clock();
    if (turn === null) change((state) => ({ ...state, turn: 1 - seat }));
    else if (seat !== turn || !running) return;
    else change((state) => ({ ...state, left: settle(at, pace[1] * 1000), turn: 1 - seat }));
    setNow(at);
    setSince(at);
    navigator.vibrate?.(8);
  };
  const pause = () => {
    const at = clock();
    if (running) change((state) => ({ ...state, left: settle(at) }));
    setNow(at);
    setSince(running ? null : at);
  };
  const wins = (winner: number | null) => {
    setOpen(null);
    void actions.add(
      match.sides.map((side) => ({
        sideId: side.id,
        ...(winner === null ? { points: 0 } : {}),
        won: side.id === winner,
        extras: null,
      })),
      match.entries.length,
    );
  };

  return (
    <>
      <div className="life-table">
        {match.sides.map((side, seat) => (
          <div key={side.id} className="life-row">
            <section
              className={`life-seat is-color-${seat}${running && turn !== seat ? ' is-waiting' : ''}`}
              aria-label={label(side)}
            >
              <div className="table-turn" data-turn={seat === 0 ? 180 : 0}>
                <button
                  type="button"
                  className={`clock-press${remaining(seat) < LOW_MS ? ' is-low' : ''}`}
                  aria-label={`${label(side)}: ${shown(remaining(seat))}. Ya he movido`}
                  onClick={() => press(seat)}
                >
                  <strong>{shown(remaining(seat))}</strong>
                  <span>
                    {turn === null ? `${label(side)} · toca si empieza el otro` : label(side)}
                  </span>
                </button>
              </div>
            </section>
          </div>
        ))}
        <div className="table-hub">
          <button
            type="button"
            aria-label={running ? 'Pausa' : 'Seguir'}
            disabled={turn === null}
            onClick={pause}
          >
            {running ? (
              <Pause size={22} aria-hidden="true" />
            ) : (
              <Play size={22} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-label="Opciones"
            onClick={() => {
              if (running) pause();
              setOpen('menu');
            }}
          >
            <Menu size={22} aria-hidden="true" />
          </button>
        </div>
      </div>
      {open && (
        <TableDialog
          title={open === 'flag' ? 'Se acabó el tiempo' : match.gameName}
          onClose={() => setOpen(null)}
          wide={open === 'menu'}
        >
          {open === 'menu' && (
            <fieldset className="table-starts">
              <legend>Empezar de cero a (minutos)</legend>
              {PACES.map(([minutes, extra]) => (
                <button
                  key={minutes}
                  type="button"
                  className="table-btn"
                  aria-pressed={pace[0] === minutes && pace[1] === extra}
                  onClick={() => {
                    setSince(null);
                    change(() => fresh([minutes, extra]));
                    setOpen(null);
                  }}
                >
                  {minutes}
                  {extra > 0 && `+${extra}`}
                </button>
              ))}
            </fieldset>
          )}
          <div className="table-choices">
            {match.sides.map((side, seat) => (
              <button
                key={side.id}
                type="button"
                className={`table-btn is-color-${seat}`}
                disabled={actions.busy}
                onClick={() => wins(side.id)}
              >
                Gana {label(side)}
              </button>
            ))}
            <button
              type="button"
              className="table-btn"
              disabled={actions.busy}
              onClick={() => wins(null)}
            >
              Tablas
            </button>
            <button
              type="button"
              className="table-btn"
              onClick={open === 'menu' ? onClose : () => setOpen(null)}
            >
              {open === 'menu' ? 'Salir' : 'Cerrar'}
            </button>
          </div>
        </TableDialog>
      )}
    </>
  );
}
