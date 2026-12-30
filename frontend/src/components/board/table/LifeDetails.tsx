import { useState } from 'react';
import { Repeat2, Shield, Skull, type LucideIcon } from 'lucide-react';
import type { LifeSeat } from './lifeGame';
import NumberPad from './NumberPad';
import type { LifeTool } from './tableTools';
import { usePress } from './usePress';

function Counter({
  icon: Icon,
  about,
  label,
  value,
  note,
  onChange,
}: {
  icon: LucideIcon;
  /** Qué se cuenta, dicho con todas las letras. */
  about: string;
  label: string;
  value: number;
  note?: string;
  onChange: (delta: number) => void;
}) {
  const less = usePress(
    () => onChange(-1),
    () => onChange(-5),
  );
  const more = usePress(
    () => onChange(1),
    () => onChange(5),
  );
  return (
    <li>
      <Icon size={20} role="img" aria-label={about} />
      <span className="life-counter-name">
        {label}
        {note && <small>{note}</small>}
      </span>
      <button type="button" aria-label={`${about}: quitar 1`} {...less}>
        −
      </button>
      <strong>{value}</strong>
      <button type="button" aria-label={`${about}: sumar 1`} {...more}>
        +
      </button>
    </li>
  );
}

export interface Rival {
  /** `lado` o `lado:2`, su segundo comandante. */
  key: string;
  name: string;
}

/** Lo que no se toca a cada momento: comandantes, veneno, lo que afecta a todos y rendirse. */
export default function LifeDetails({
  seat,
  tool,
  rivals,
  monarch,
  duel,
  choosing,
  onStart,
  onLife,
  onHit,
  onCounter,
  onRivals,
  onPartners,
  onMonarch,
  onOut,
}: {
  seat: LifeSeat;
  tool: LifeTool;
  rivals: Rival[];
  monarch: boolean;
  duel: boolean;
  /** Aún no ha pasado nada: se elige con cuánto se empieza. */
  choosing: boolean;
  onStart: (life: number) => void;
  onLife: (delta: number) => void;
  onHit: (key: string, delta: number) => void;
  onCounter: (counter: 'poison' | 'casts', delta: number) => void;
  onRivals: (drain: boolean) => void;
  onPartners: () => void;
  onMonarch: () => void;
  onOut: () => void;
}) {
  const [typing, setTyping] = useState(false);
  // Aquí no se ven las vidas de los demás: lo pulsado se cuenta en el propio botón.
  const [dealt, setDealt] = useState({ all: 0, drain: 0 });
  const times = (count: number) => count > 0 && <small> ×{count}</small>;
  const use = (then: (amount: number) => void) => (amount: number) => {
    setTyping(false);
    then(amount);
  };
  if (typing) {
    return (
      <NumberPad
        uses={[
          { label: 'Quitar', onUse: use((amount) => onLife(-amount)) },
          { label: 'Sumar', onUse: use(onLife) },
          {
            label: 'Dejar en',
            onUse: use((amount) => (choosing ? onStart(amount) : onLife(amount - seat.life))),
          },
        ]}
      />
    );
  }
  return (
    <>
      {tool.own && choosing && (
        <fieldset className="table-starts">
          <legend>Empieza con</legend>
          {tool.starts.map((amount) => (
            <button
              key={amount}
              type="button"
              className="table-btn"
              aria-pressed={amount === seat.life}
              onClick={() => onStart(amount)}
            >
              {amount}
            </button>
          ))}
        </fieldset>
      )}
      <ul className="life-counters">
        {tool.commander &&
          rivals.map(({ key, name }) => (
            <Counter
              key={key}
              icon={Shield}
              about={`Daño del comandante de ${name}`}
              label={name}
              value={seat.hits[key] ?? 0}
              onChange={(delta) => onHit(key, delta)}
            />
          ))}
        {tool.poison && (
          <Counter
            icon={Skull}
            about="Veneno"
            label="Veneno"
            value={seat.poison}
            onChange={(delta) => onCounter('poison', delta)}
          />
        )}
        {tool.commander && (
          <Counter
            icon={Repeat2}
            about="Veces que he vuelto a lanzar a mi comandante"
            label="Relanzado"
            note={seat.casts ? `+${seat.casts * 2} de maná` : undefined}
            value={seat.casts}
            onChange={(delta) => onCounter('casts', delta)}
          />
        )}
      </ul>
      <div className="table-choices is-wide">
        {tool.commander && (
          <>
            <button
              type="button"
              className="table-btn"
              onClick={() => {
                setDealt({ ...dealt, all: dealt.all + 1 });
                onRivals(false);
              }}
            >
              Rivales −1{times(dealt.all)}
            </button>
            <button
              type="button"
              className="table-btn"
              onClick={() => {
                setDealt({ ...dealt, drain: dealt.drain + 1 });
                onRivals(true);
              }}
            >
              Rivales −1, yo +1{times(dealt.drain)}
            </button>
            <button type="button" className="table-btn" aria-pressed={monarch} onClick={onMonarch}>
              Monarca
            </button>
            <button
              type="button"
              className="table-btn"
              aria-pressed={!!seat.partners}
              onClick={onPartners}
            >
              Llevo dos
            </button>
          </>
        )}
        <button type="button" className="table-btn" onClick={() => setTyping(true)}>
          Otra cantidad
        </button>
        {tool.half && (
          <button
            type="button"
            className="table-btn"
            onClick={() => onLife(-Math.floor(seat.life / 2))}
          >
            Mitad
          </button>
        )}
        {!tool.score && (
          <button type="button" className="table-btn is-danger" onClick={onOut}>
            {duel ? 'Me rindo' : 'Estoy fuera'}
          </button>
        )}
      </div>
    </>
  );
}
