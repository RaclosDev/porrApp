import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import Field from '../Field';

interface Props {
  busy: boolean;
  onAddPlayer: (name: string) => Promise<boolean>;
  label?: string;
  /** Al abrirse a petición de quien lo usa, el cursor va directo al nombre. */
  focusOnOpen?: boolean;
}

export default function TrackerAddPlayer({
  busy,
  onAddPlayer,
  label = 'Nombre del jugador',
  focusOnOpen = false,
}: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [added, setAdded] = useState('');

  useEffect(() => {
    if (focusOnOpen) input.current?.focus();
  }, [focusOnOpen]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || busy || sending.current) return;
    sending.current = true;
    setPending(true);
    setAdded('');
    // En blanco ya, para ir escribiendo el siguiente; si falla, vuelve.
    setName('');
    try {
      if (await onAddPlayer(clean)) {
        setAdded(`${clean}, añadido.`);
        input.current?.focus();
      } else {
        setName((typed) => typed || clean);
      }
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  return (
    <form className="tracker-player-form" onSubmit={submit}>
      <Field id={id} label={label}>
        {(control) => (
          <div className="tracker-add-player">
            <input
              {...control}
              ref={input}
              className="glass-input"
              maxLength={40}
              autoComplete="off"
              placeholder="Escribe su nombre"
              value={name}
              readOnly={busy && !pending && !name}
              onChange={(event) => setName(event.target.value)}
            />
            <button
              type="submit"
              className="glass-btn create-league-small-btn"
              disabled={busy || pending || !name.trim()}
            >
              {pending ? 'Añadiendo…' : 'Añadir'}
            </button>
          </div>
        )}
      </Field>
      {added && (
        <p className="tracker-note" role="status">
          {added}
        </p>
      )}
    </form>
  );
}
