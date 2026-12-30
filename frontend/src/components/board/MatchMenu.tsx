import { MoreHorizontal } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import SheetDialog from '../SheetDialog';

export interface MenuAction {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  danger?: boolean;
}

/** «···»: lo que se hace pocas veces con una partida o un torneo, en una hoja y no a la vista. */
export default function MatchMenu({
  title,
  actions,
  busy,
}: {
  title: string;
  actions: (MenuAction | false | undefined)[];
  busy?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shown = actions.filter((action) => !!action);
  if (shown.length === 0) return null;
  return (
    <>
      <button
        type="button"
        className="poker-corner-btn board-menu-btn"
        aria-haspopup="dialog"
        aria-label="Más opciones"
        title="Más opciones"
        onClick={() => setOpen(true)}
      >
        <MoreHorizontal size={20} strokeWidth={2.25} aria-hidden="true" />
      </button>
      {open && (
        <SheetDialog title={title} onClose={() => setOpen(false)}>
          <ul className="sheet-dialog-body board-menu">
            {shown.map((action) => (
              <li key={action.label}>
                <button
                  type="button"
                  className={action.danger ? 'is-danger' : undefined}
                  disabled={busy}
                  onClick={() => {
                    setOpen(false);
                    action.onSelect();
                  }}
                >
                  {action.icon}
                  {action.label}
                </button>
              </li>
            ))}
          </ul>
        </SheetDialog>
      )}
    </>
  );
}
