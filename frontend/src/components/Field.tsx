import { TriangleAlert, X } from 'lucide-react';
import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';

/** Props de accesibilidad que `Field` pasa al control: id para la etiqueta, ayuda y error. */
interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

interface FieldProps {
  label: ReactNode;
  /** Ayuda bajo el control; se enlaza con `aria-describedby`. */
  hint?: ReactNode;
  /** Error del campo; con él, el control se marca `aria-invalid` y el aviso se anuncia. */
  error?: ReactNode;
  /** Añade «(opcional)» tras la etiqueta. */
  optional?: boolean;
  /** Clases extra del contenedor (para colocarlo en una rejilla o una fila). */
  className?: string;
  /** Un `id` propio, si el control ya lo necesita desde fuera. */
  id?: string;
  /**
   * El control (un solo elemento: recibe `id`, `aria-describedby` y `aria-invalid`), o una función
   * que recibe esas props cuando el control va dentro de otra caja (un botón al lado, una unidad).
   */
  children: ReactElement | ((control: FieldControlProps) => ReactNode);
}

/**
 * Un campo de formulario: etiqueta, control, ayuda y error con el mismo aspecto en toda la app.
 * La etiqueta apunta al control con `htmlFor`/`id`; ayuda y error se enlazan con `aria-describedby`.
 */
export default function Field({
  label,
  hint,
  error,
  optional,
  className,
  id,
  children,
}: FieldProps) {
  const generated = useId();
  const controlId = id ?? generated;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const hasHint = hint != null && hint !== false && hint !== '';
  const hasError = error != null && error !== false && error !== '';
  const describedBy = [hasHint && hintId, hasError && errorId].filter(Boolean).join(' ');
  const control: FieldControlProps = {
    id: controlId,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    ...(hasError ? { 'aria-invalid': true as const } : {}),
  };
  return (
    <div className={className ? `field ${className}` : 'field'}>
      <label className="field-label" htmlFor={controlId}>
        {label}
        {optional && <span className="field-optional"> (opcional)</span>}
      </label>
      {typeof children === 'function' ? children(control) : cloneElement(children, control)}
      {hasHint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
      {hasError && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

/**
 * El error de un campo. `Field` lo pinta solo; se usa suelto cuando el «control» es un grupo
 * (una lista de radios) y quien lo enlaza con `aria-describedby` es el grupo.
 */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="field-error" role="alert">
      {children}
    </p>
  );
}

/**
 * Aviso de un formulario entero (al enviar o al guardar): el mismo bloque en toda la app. Con
 * `onDismiss` lleva icono y un botón para descartarlo.
 */
export function FormError({
  children,
  className,
  onDismiss,
}: {
  children: ReactNode;
  className?: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      className={['form-error', onDismiss && 'is-dismissible', className].filter(Boolean).join(' ')}
      role="alert"
    >
      {onDismiss && <TriangleAlert size={16} aria-hidden="true" />}
      <span>{children}</span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Descartar aviso">
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
