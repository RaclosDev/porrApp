import type { PokerEdit } from '../../services/endpoints/poker';

const hour = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });

/** Registro de las correcciones a mano del organizador: «Raclos dejó a Marta con 3 recompras · 23:10». */
export default function PokerEditLog({
  edits,
  heading = 'Cambios del organizador',
}: {
  edits: PokerEdit[];
  heading?: string;
}) {
  if (edits.length === 0)
    return <p className="poker-edit-empty">Aún no se ha corregido nada a mano.</p>;
  return (
    <section className="poker-edit-log" aria-label={heading}>
      <h3>{heading}</h3>
      <ol>
        {[...edits].reverse().map((edit) => (
          <li key={`${edit.at}-${edit.text}`}>
            <span>
              <strong>{edit.by}</strong> {edit.text}
            </span>
            <time dateTime={new Date(edit.at).toISOString()}>{hour.format(edit.at)}</time>
          </li>
        ))}
      </ol>
    </section>
  );
}
