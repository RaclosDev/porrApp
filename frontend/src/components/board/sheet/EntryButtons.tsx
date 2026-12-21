interface Props {
  /** Texto del botón al apuntar; al corregir, siempre «Guardar corrección». */
  saveLabel: string;
  editing: boolean;
  disabled: boolean;
  onSave: () => void;
  onCancel?: () => void;
}

/** Guardar lo apuntado y, si se está corrigiendo, cancelar. */
export default function EntryButtons({ saveLabel, editing, disabled, onSave, onCancel }: Props) {
  return (
    <div className="tracker-actions">
      <button type="button" className="glass-btn primary-btn" disabled={disabled} onClick={onSave}>
        {editing ? 'Guardar corrección' : saveLabel}
      </button>
      {onCancel && (
        <button type="button" className="glass-btn" onClick={onCancel}>
          Cancelar
        </button>
      )}
    </div>
  );
}
