import { Crown, Shield, Skull, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LifeSeat } from './lifeGame';
import type { LifeTool, Turn } from './tableTools';

/** Lo que hay que dejar pulsado para que cuente de más en más, y cada cuánto repite. */
const HOLD_MS = 450;
/** El cambio acumulado se queda a la vista este rato: así nadie duda de si ha contado bien. */
const DELTA_MS = 2200;

interface Props {
  name: string;
  color: number;
  turn: Turn;
  seat: LifeSeat;
  tool: LifeTool;
  /** Partidas ganadas en un mejor de tres. */
  wins?: number;
  starts: boolean;
  monarch: boolean;
  /** Puesto en el que ha caído. */
  out?: number | null;
  /** Se está eligiendo sitio: el toque lo elige. */
  picking?: { chosen: boolean; onPick: () => void };
  lit?: boolean;
  onLife: (delta: number) => void;
  onDetails: () => void;
}

/** Media zona del sitio: un toque, o dejar pulsado para ir de más en más. */
function LifeZone({
  sign,
  label,
  onTap,
  onHold,
}: {
  sign: 1 | -1;
  label: string;
  onTap: () => void;
  onHold: () => void;
}) {
  const timer = useRef(0);
  const held = useRef(false);
  const repeat = useRef(onHold);
  useEffect(() => {
    repeat.current = onHold;
  });
  useEffect(() => () => window.clearInterval(timer.current), []);
  const release = () => window.clearInterval(timer.current);
  return (
    <button
      type="button"
      className={`life-zone ${sign < 0 ? 'is-less' : 'is-more'}`}
      aria-label={label}
      onPointerDown={() => {
        held.current = false;
        release();
        timer.current = window.setInterval(() => {
          held.current = true;
          repeat.current();
        }, HOLD_MS);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        // Al soltar tras dejar pulsado ya ha contado.
        if (held.current) held.current = false;
        else onTap();
      }}
    >
      <span aria-hidden="true">{sign < 0 ? '−' : '+'}</span>
    </button>
  );
}

/** El sitio de un jugador: medio para restar, medio para sumar y su cifra en grande. */
export default function LifeSeatPanel(props: Props) {
  const { name, color, turn, seat, tool, wins, starts, monarch, out, picking, lit } = props;
  const [delta, setDelta] = useState(0);
  const forget = useRef(0);
  useEffect(() => () => window.clearTimeout(forget.current), []);
  const change = (amount: number) => {
    props.onLife(amount);
    setDelta((sum) => sum + amount);
    window.clearTimeout(forget.current);
    forget.current = window.setTimeout(() => setDelta(0), DELTA_MS);
    navigator.vibrate?.(8);
  };
  const zone = (sign: 1 | -1) => (
    <LifeZone
      sign={sign}
      label={`${name}: ${sign < 0 ? 'quitar' : 'sumar'} ${tool.step}`}
      onTap={() => change(sign * tool.step)}
      onHold={() => change(sign * tool.hold)}
    />
  );
  const worst = Math.max(0, ...Object.values(seat.hits));
  const down = out !== undefined;
  return (
    <section
      className={`life-seat is-color-${color}${down ? ' is-out' : ''}${lit ? ' is-lit' : ''}`}
      aria-label={name}
    >
      <div className="table-turn" data-turn={turn}>
        {!down && !picking && zone(-1)}
        {!down && !picking && zone(1)}
        <p
          className={`life-total${String(seat.life).length > 3 ? ' is-long' : ''}`}
          aria-live="polite"
        >
          {down ? (out ? `${out}.º` : 'Fuera') : seat.life}
          {delta !== 0 && (
            <span className="life-delta">{delta > 0 ? `+${delta}` : `−${-delta}`}</span>
          )}
        </p>
        <div className="life-foot">
          <p className="life-name">
            {monarch && <Crown size={16} aria-label="Monarca" />}
            <span>{name}</span>
            {wins !== undefined && (
              <span className="life-wins" aria-label={`${wins} ganadas`}>
                {wins}
              </span>
            )}
            {starts && !down && <span className="life-starts">Empieza</span>}
          </p>
          {!picking && (
            <button
              type="button"
              className="life-more"
              aria-label={`Más de ${name}`}
              onClick={props.onDetails}
            >
              {seat.poison > 0 && (
                <span className={seat.poison >= 7 ? 'is-close' : undefined}>
                  <Skull size={16} aria-label="Veneno" /> {seat.poison}
                </span>
              )}
              {worst > 0 && (
                <span className={worst >= 15 ? 'is-close' : undefined}>
                  <Shield size={16} aria-label="Daño de comandante" /> {worst}
                </span>
              )}
              {seat.poison === 0 && worst === 0 && (
                <SlidersHorizontal size={18} aria-hidden="true" />
              )}
            </button>
          )}
        </div>
        {picking && (
          <button
            type="button"
            className={`life-pick${picking.chosen ? ' is-chosen' : ''}`}
            aria-pressed={picking.chosen}
            onClick={picking.onPick}
          >
            <span className="sr-only">{name}</span>
          </button>
        )}
      </div>
    </section>
  );
}
