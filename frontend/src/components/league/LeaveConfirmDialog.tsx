import { TriangleAlert } from 'lucide-react';
import { ignoreDoubleTap } from '../../utils/ignoreDoubleTap';

interface LeaveConfirmDialogProps {
  onClose: () => void;
  setLeaveConfirmOpen: (open: boolean) => void;
}

/** Confirmación para cerrar el panel con cambios sin guardar. */
export default function LeaveConfirmDialog({
  onClose,
  setLeaveConfirmOpen,
}: LeaveConfirmDialogProps) {
  return (
    <div
      className="league-admin-confirm-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="league-admin-leave-title"
    >
      <div className="league-admin-confirm-dialog">
        <span className="league-admin-confirm-icon">
          <TriangleAlert size={20} aria-hidden="true" />
        </span>
        <h3 id="league-admin-leave-title">¿Descartar los cambios?</h3>
        <p>Lo que no has guardado se perderá.</p>
        <div className="league-admin-confirm-actions">
          <button
            type="button"
            className="league-admin-btn is-ghost"
            onClick={(event) => {
              ignoreDoubleTap(event);
              setLeaveConfirmOpen(false);
            }}
            autoFocus
          >
            Seguir editando
          </button>
          <button
            type="button"
            className="league-admin-btn is-danger"
            onClick={(event) => {
              ignoreDoubleTap(event);
              onClose();
            }}
          >
            Descartar y cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
