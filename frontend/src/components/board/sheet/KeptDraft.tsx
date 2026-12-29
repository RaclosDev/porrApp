interface Props {
  /** Lo que se ha quedado sin guardar; una línea por cada cosa. */
  text: string | string[];
  onClear: () => void;
  clearLabel?: string;
  onRetry?: () => void;
  disabled?: boolean;
}

/** Lo escrito se ha quedado sin sitio o no ha llegado: se avisa, y solo se borra a petición. */
export default function KeptDraft({
  text,
  onClear,
  clearLabel = 'Borrar lo escrito',
  onRetry,
  disabled,
}: Props) {
  return (
    <p className={`board-undo panel-in${onRetry ? ' flex-wrap' : ''}`} role="status">
      {/* Con dos botones, el texto lleva su propia línea: en el móvil no cabe al lado. */}
      <span className={onRetry ? 'basis-full' : undefined}>
        {[text].flat().map((line, index) => (
          <span key={index} className="block">
            {line}
          </span>
        ))}
      </span>
      {onRetry && (
        <button type="button" className="ml-auto" onClick={onRetry} disabled={disabled}>
          Reintentar
        </button>
      )}
      <button type="button" onClick={onClear}>
        {clearLabel}
      </button>
    </p>
  );
}
