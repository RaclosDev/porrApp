import { useRef, type ReactNode } from 'react';
import { useDialogFocus } from '../../../hooks/useDialogFocus';
import type { Turn } from './tableTools';

/** Ventana encima de la mesa, girada hacia quien la ha abierto. */
export default function TableDialog({
  title,
  turn = 0,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  turn?: Turn;
  /** En dos columnas si no cabe a lo alto. */
  wide?: boolean;
  /** Sin él, hay que elegir una de sus opciones. */
  onClose?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, { onEscape: onClose });
  return (
    <div className="table-overlay">
      <div className="table-turn" data-turn={turn}>
        {onClose && (
          <button
            type="button"
            className="table-scrim"
            tabIndex={-1}
            aria-hidden="true"
            onClick={onClose}
          />
        )}
        <div
          ref={ref}
          className={`table-dialog${wide ? ' is-wide' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          tabIndex={-1}
        >
          <h2>{title}</h2>
          {children}
        </div>
      </div>
    </div>
  );
}
