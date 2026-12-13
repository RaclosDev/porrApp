import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Link } from 'react-router-dom';

interface AuthDialogProps {
  children: ReactNode;
  onClose: () => void;
  labelledBy: string;
}

/**
 * Ventana del acceso sobre la página pública: diálogo nativo (atrapa el foco, Esc cierra), fondo
 * velado y la página quieta debajo mientras está abierto.
 */
export default function AuthDialog({ children, onClose, labelledBy }: AuthDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, []);

  return (
    // El clic en el fondo es un atajo con ratón o dedo; con teclado se cierra con Esc (onCancel) o con
    // el botón de cerrar.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      className="fam fam-access-dialog"
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Un clic fuera de la tarjeta cae en el propio <dialog> (el fondo velado): cierra.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {/* La ventana común (family.css, «Acceso único»): la X, la tarjeta y, debajo, la demo. */}
      <div className="fam-access-dialog__body">
        <button type="button" className="fam-access__close" aria-label="Cerrar" onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
        <div className="fam-access">{children}</div>
        <Link to="/demo" className="fam-access__btn fam-access-demo">
          Probar la demo sin registrarte
        </Link>
      </div>
    </dialog>
  );
}
