import { useState } from 'react';
import type { useBoardLeague } from '../../hooks/useBoardLeague';
import { scheduleNight, type BoardLeague } from '../../services/endpoints/board';
import Field from '../Field';
import PokerDatePicker from '../poker/PokerDatePicker';
import SheetDialog from '../SheetDialog';
import { boardToday } from './boardFormat';

/** Programar una quedada: el botón bajo la mesa, como «Programar otro torneo», y su hoja. */
export default function PlanNight({
  board,
  league,
}: {
  board: ReturnType<typeof useBoardLeague>;
  league: BoardLeague;
}) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(boardToday);
  const [title, setTitle] = useState('');
  return (
    <>
      <button
        type="button"
        className="glass-btn poker-schedule-another"
        aria-haspopup="dialog"
        onClick={() => {
          setDay(boardToday());
          setOpen(true);
        }}
      >
        Programar quedada
      </button>
      {open && (
        <SheetDialog
          title="Programar quedada"
          subtitle={league.name}
          onClose={() => setOpen(false)}
        >
          <form
            className="sheet-dialog-body board-plan"
            onSubmit={(event) => {
              event.preventDefault();
              void board
                .change(() => scheduleNight(league.id, day, title.trim()), 'No se pudo programar')
                .then((next) => {
                  if (!next) return;
                  setTitle('');
                  setOpen(false);
                });
            }}
          >
            <PokerDatePicker label="Fecha" value={day} onChange={setDay} />
            <Field label="Nombre" optional>
              <input
                className="glass-input"
                value={title}
                maxLength={80}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Noche Catán"
              />
            </Field>
            <button type="submit" className="glass-btn primary-btn" disabled={board.busy}>
              Programar
            </button>
          </form>
        </SheetDialog>
      )}
    </>
  );
}
