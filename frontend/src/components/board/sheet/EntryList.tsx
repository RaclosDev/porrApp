import { ignoreDoubleTap } from '../../../utils/ignoreDoubleTap';
import { useEffect, useRef, useState } from 'react';
import type { BoardEntry, BoardMatch, BoardSide } from '../../../services/endpoints/board';
import { listUndoToast } from '../../../utils/listUndoToast';
import ShownTotal from '../ShownTotal';
import { formatTime, isSingleShot, signed } from '../boardFormat';
import EntryInput from './EntryInput';
import { entryKey, useFormKey } from './draft';
import { roundFieldsOf, hasBreakdown } from './entryValues';
import type { EntryInputProps, SheetPartProps } from './sheetTypes';

/** Sin acciones, la lista es de solo lectura. */
type Props = Omit<SheetPartProps, 'actions'> &
  Partial<Pick<EntryInputProps, 'actions'>> &
  Pick<EntryInputProps, 'closed' | 'onDraft'> & {
    /** La corrección abierta tiene algo sin guardar: no se cierra sola ni se cambia por otra. */
    written?: boolean;
  };

/** Los apuntes hechos; tocar uno lo corrige. */
export default function EntryList({ match, label, actions, closed, onDraft, written }: Props) {
  // Se guarda el apunte y no solo cuál es: si otro lo borra, lo escrito sigue teniendo a qué referirse.
  const [opened, setOpened] = useState<BoardEntry | null>(
    () => actions?.kept?.read('edit')?.editing ?? null,
  );
  const editing = opened?.id ?? null;
  const live = match.entries.find((entry) => entry.id === editing);
  const editingEntry = live ?? (written ? (opened ?? undefined) : undefined);
  const formKey = useFormKey(written, entryKey(live));
  const editor = useRef<HTMLDivElement>(null);
  const openers = useRef(new Map<number, HTMLButtonElement>());
  // Al abrirse, el foco pasa al formulario (a la caja, para no sacar el teclado del móvil); al cerrarse, vuelve.
  useEffect(() => {
    if (editing === null) return;
    editor.current?.focus({ preventScroll: true });
    editor.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [editing]);
  const open = (entry: BoardEntry) => {
    if (!written || !opened) setOpened(entry);
    else editor.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  };
  const close = () => {
    const opener =
      openers.current.get(editing ?? -1) ?? [...openers.current.values()][openers.current.size - 1];
    actions?.kept?.write('edit', null);
    setOpened(null);
    opener?.focus();
  };
  const mode = match.rules.mode ?? null;
  const categories = roundFieldsOf(match);

  if (mode === 'ELIMINATION') return <FallList match={match} label={label} actions={actions} />;

  const busts = bustsOf(match);
  const rowName = (entry: BoardEntry) =>
    mode === 'CATEGORIES'
      ? 'Total'
      : match.sheet === 'SETS'
        ? `J${entry.set ?? ''} · M${entry.number}`
        : String(entry.number);
  const cell = (entry: BoardEntry, side: BoardSide) => {
    const value = entry.values.find((item) => item.sideId === side.id);
    if (!value) return '';
    if (busts.has(`${entry.id}-${side.id}`)) return `${value.points} · se pasó`;
    if (match.sheet === 'SETS' && entry.values.every((item) => !item.points)) {
      return value.won ? 'Gana el juego' : '–';
    }
    const parts: string[] = [];
    if (mode === 'BIDS') {
      return (
        <>
          {value.extras?.bid ?? 0}/{value.extras?.made ?? 0}{' '}
          <small>{signed(value.points ?? 0)}</small>
        </>
      );
    }
    if (mode === 'TIME' && value.points !== null && value.points !== undefined) {
      return formatTime(value.points);
    }
    if (value.points !== null && value.points !== undefined) parts.push(String(value.points));
    if (value.won) parts.push('✓');
    return parts.join(' ');
  };

  return (
    <section className="board-entries" aria-label="Apuntes">
      <div className="tracker-table-wrap">
        <table className="tracker-table board-entry-table">
          <thead>
            <tr>
              <th scope="col">
                {mode === 'CATEGORIES' ? 'Apartado' : match.sheet === 'SETS' ? 'Juego · mano' : '#'}
              </th>
              {match.sides.map((side) => (
                <th key={side.id} scope="col" className="is-num">
                  {label(side)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {hasBreakdown(match) &&
              match.entries.slice(-1).flatMap((entry) =>
                categories.map((field) => (
                  <tr
                    key={field.key}
                    className={actions ? 'is-clickable' : undefined}
                    onClick={actions ? () => open(entry) : undefined}
                  >
                    <th scope="row">{field.label}</th>
                    {match.sides.map((side) => (
                      <td key={side.id} className="is-num">
                        {entry.values.find((value) => value.sideId === side.id)?.extras?.[
                          field.key
                        ] ?? 0}
                      </td>
                    ))}
                  </tr>
                )),
              )}
            {match.entries.map((entry) => (
              <tr
                key={entry.id}
                className={actions ? 'is-clickable' : undefined}
                onClick={actions ? () => open(entry) : undefined}
              >
                <th scope="row">
                  {actions ? (
                    // Con el dedo vale toda la fila; el botón es para el teclado y el lector de pantalla.
                    <button
                      type="button"
                      className="board-entry-open"
                      aria-label={`${rowName(entry)}: corregir`}
                      ref={(element) => {
                        if (element) openers.current.set(entry.id, element);
                        else openers.current.delete(entry.id);
                      }}
                    >
                      {rowName(entry)}
                    </button>
                  ) : (
                    rowName(entry)
                  )}
                </th>
                {match.sides.map((side) => (
                  <td key={side.id} className="is-num">
                    {cell(entry, side)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {match.sheet === 'ROUND_POINTS' && match.entries.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row">{mode === 'COUNTDOWN' ? 'Queda' : 'Total'}</th>
                {match.sides.map((side) => (
                  <td key={side.id} className="is-num board-category-total">
                    <ShownTotal
                      rules={match.rules}
                      total={match.state.sides.find((item) => item.sideId === side.id)?.total ?? 0}
                    />
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {actions && (
        <p className="poker-note">
          {match.entries.length === 1 && isSingleShot(match.sheet, match.rules)
            ? 'Toca el resultado para cambiarlo.'
            : 'Toca un apunte para corregirlo.'}
        </p>
      )}
      {actions && editingEntry && (
        <div
          ref={editor}
          className="board-edit panel-in"
          role="group"
          aria-label="Corregir el apunte"
          tabIndex={-1}
        >
          <EntryInput
            key={formKey}
            match={match}
            label={label}
            actions={actions}
            editing={editingEntry}
            onDone={close}
            onDraft={onDraft}
            closed={closed || !live}
          />
          {!closed && live && (
            <button
              type="button"
              className="glass-btn danger-btn"
              disabled={actions.busy}
              onClick={() => {
                const removed = editingEntry;
                // Solo el último apunte se puede volver a crear igual (al final de la lista y sin
                // número de juego ni nota); otro se borra sin vuelta atrás, como hasta ahora.
                const restorable =
                  removed.id === match.entries[match.entries.length - 1]?.id &&
                  match.sheet !== 'SETS' &&
                  !removed.note;
                void actions.remove(removed.id).then((ok) => {
                  if (!ok) return;
                  close();
                  if (restorable) {
                    listUndoToast(
                      `Apunte ${removed.number} borrado`,
                      () => actions.add(removed.values),
                      `board-entry-${removed.id}`,
                    );
                  }
                });
              }}
            >
              Borrar este apunte
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Orden de caída: la lista de quién cayó; solo se deshace la última. */
function FallList({ match, label, actions }: Props) {
  const out = new Set<number>();
  const falls = match.entries.map((entry) => {
    const fallen = match.sides.filter(
      (side) =>
        !out.has(side.id) && !entry.values.find((value) => value.sideId === side.id)?.points,
    );
    fallen.forEach((side) => out.add(side.id));
    return { entry, fallen };
  });
  const last = match.entries[match.entries.length - 1];
  return (
    <section className="board-entries" aria-label="Apuntes">
      <ol className="board-falls">
        {falls.map(({ entry, fallen }) => (
          <li key={entry.id}>
            <span>{entry.number}.ª caída</span>
            <strong>{fallen.map(label).join(' y ')}</strong>
          </li>
        ))}
      </ol>
      {actions && last && (
        <button
          type="button"
          className="glass-btn create-league-small-btn"
          disabled={actions.busy}
          onClick={(event) => {
            ignoreDoubleTap(event);
            void actions.remove(last.id);
          }}
        >
          Deshacer la última caída
        </button>
      )}
    </section>
  );
}

/** Cuenta atrás a cero: apuntes en los que alguien tiró más de lo que le quedaba. */
function bustsOf(match: BoardMatch) {
  const busts = new Set<string>();
  if (match.rules.mode === 'COUNTDOWN' && match.rules.atTarget !== 'OUT' && match.rules.start) {
    const done = new Map<number, number>();
    for (const entry of match.entries) {
      for (const value of entry.values) {
        const before = done.get(value.sideId) ?? 0;
        const points = value.points ?? 0;
        if (before + points > match.rules.start) busts.add(`${entry.id}-${value.sideId}`);
        else done.set(value.sideId, before + points);
      }
    }
  }
  return busts;
}
