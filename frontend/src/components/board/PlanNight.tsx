import { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import type { useBoardLeague } from '../../hooks/useBoardLeague';
import { scheduleNight, type BoardLeague } from '../../services/endpoints/board';
import Field from '../Field';
import { boardToday } from './boardFormat';
import { focusOnMount } from './radioKeys';

/** Programar una quedada desde Inicio: un botón discreto que se abre en su sitio. */
export default function PlanNight({
  board,
  league,
}: {
  board: ReturnType<typeof useBoardLeague>;
  league: BoardLeague;
}) {
  const [open, setOpen] = useState(false);
  // Al cerrar el formulario, el foco vuelve al botón que lo abrió.
  const [closed, setClosed] = useState(false);
  const [day, setDay] = useState(boardToday);
  const [title, setTitle] = useState('');
  const close = () => {
    setOpen(false);
    setClosed(true);
  };

  if (!open)
    return (
      <button
        type="button"
        className="board-add-row board-plan-open"
        ref={closed ? focusOnMount : undefined}
        onClick={() => {
          setDay(boardToday());
          setOpen(true);
        }}
      >
        <CalendarPlus size={18} aria-hidden="true" /> Programar quedada
      </button>
    );

  return (
    <section
      className="paper-panel album-sheet poker-panel board-plan panel-in"
      aria-labelledby="board-plan-title"
    >
      <h2 id="board-plan-title">Programar quedada</h2>
      <form
        className="board-grid-2"
        onSubmit={(event) => {
          event.preventDefault();
          void board
            .change(() => scheduleNight(league.id, day, title.trim()), 'No se pudo programar')
            .then((next) => {
              if (!next) return;
              setTitle('');
              close();
            });
        }}
      >
        <Field label="Día">
          <input
            className="glass-input"
            type="date"
            value={day}
            min={boardToday()}
            onChange={(event) => setDay(event.target.value)}
          />
        </Field>
        <Field label="Nombre" optional>
          <input
            className="glass-input"
            value={title}
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Noche Catán"
          />
        </Field>
        <div className="tracker-actions board-editor-actions">
          <button type="submit" className="glass-btn primary-btn" disabled={board.busy || !day}>
            Programar
          </button>
          <button type="button" className="glass-btn" onClick={close}>
            Cancelar
          </button>
        </div>
      </form>
    </section>
  );
}
