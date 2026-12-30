import { Repeat2, Shield, Skull, type LucideIcon } from 'lucide-react';
import type { LifeSeat } from './lifeGame';
import type { LifeTool } from './tableTools';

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
  return (
    <li>
      <Icon size={20} role="img" aria-label={about} />
      <span className="life-counter-name">
        {label}
        {note && <small>{note}</small>}
      </span>
      <button type="button" aria-label={`${about}: quitar 1`} onClick={() => onChange(-1)}>
        −
      </button>
      <strong>{value}</strong>
      <button type="button" aria-label={`${about}: sumar 1`} onClick={() => onChange(1)}>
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
  onHit,
  onCounter,
  onRivals,
  onPartners,
  onMonarch,
  onBlow,
  onOut,
}: {
  seat: LifeSeat;
  tool: LifeTool;
  rivals: Rival[];
  monarch: boolean;
  duel: boolean;
  onHit: (key: string, delta: number) => void;
  onCounter: (counter: 'poison' | 'casts', delta: number) => void;
  onRivals: (drain: boolean) => void;
  onPartners: () => void;
  onMonarch: () => void;
  /** Un golpe de esa cantidad, o la mitad de lo que queda. */
  onBlow: (amount: number) => void;
  onOut: () => void;
}) {
  return (
    <>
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
            <button type="button" className="table-btn" onClick={() => onRivals(false)}>
              Rivales −1
            </button>
            <button type="button" className="table-btn" onClick={() => onRivals(true)}>
              Drenar 1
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
        {tool.blows?.map((amount) => (
          <button key={amount} type="button" className="table-btn" onClick={() => onBlow(amount)}>
            −{amount}
          </button>
        ))}
        {tool.blows && (
          <button
            type="button"
            className="table-btn"
            onClick={() => onBlow(Math.floor(seat.life / 2))}
          >
            Mitad
          </button>
        )}
        <button type="button" className="table-btn is-danger" onClick={onOut}>
          {duel ? 'Me rindo' : 'Estoy fuera'}
        </button>
      </div>
    </>
  );
}
