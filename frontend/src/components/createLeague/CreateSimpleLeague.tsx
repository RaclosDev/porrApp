import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LEAGUE_NAME_MAX } from '../../utils/constants';
import { errorMessage } from '../../utils/errors';

interface Props {
  title: string;
  intro: string;
  /** El campo del nombre: su id, su etiqueta y un ejemplo. */
  field: { id: string; label: string; placeholder: string };
  submitLabel: string;
  back: { to: string; label: string };
  /** Lo que se dice si falta el nombre y si el servidor no crea la liga. */
  errors: { empty: string; failed: string };
  /** Crea la liga y devuelve la pantalla a la que se va al terminar. */
  create: (name: string) => Promise<string>;
  /** Explicaciones bajo el campo. */
  children?: ReactNode;
}

/** Crear una liga que solo pide el nombre: la de póker y la de juegos de mesa. */
export default function CreateSimpleLeague({
  title,
  intro,
  field,
  submitLabel,
  back,
  errors,
  create,
  children,
}: Props) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!name.trim()) return setError(errors.empty);
    setBusy(true);
    setError('');
    try {
      navigate(await create(name.trim()), { replace: true });
    } catch (reason) {
      setError(errorMessage(reason, errors.failed));
      setBusy(false);
    }
  }

  return (
    <section className="view-section active create-league">
      <header className="create-league-header">
        <h1 className="m-0 poster-title text-[1.75rem] text-[var(--text-main)]">{title}</h1>
        <p className="create-league-progress">{intro}</p>
      </header>
      <form
        className="paper-panel album-sheet create-league-sheet"
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <div className="create-league-field">
          <label htmlFor={field.id}>{field.label}</label>
          <input
            id={field.id}
            className="glass-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={field.placeholder}
            maxLength={LEAGUE_NAME_MAX}
            autoComplete="off"
            aria-invalid={error && !name.trim() ? true : undefined}
          />
        </div>
        {children}
        {error && (
          <p className="create-league-error is-block" role="alert">
            {error}
          </p>
        )}
        <div className="create-league-nav">
          <Link to={back.to} className="glass-btn create-league-nav-btn">
            {back.label}
          </Link>
          <button
            type="submit"
            className="glass-btn primary-btn create-league-nav-btn is-primary"
            disabled={busy}
          >
            {busy ? 'Creando…' : submitLabel}
          </button>
        </div>
      </form>
    </section>
  );
}
