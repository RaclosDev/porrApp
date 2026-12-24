import { useRef, useState, useEffect, type ChangeEvent, type ReactNode } from 'react';
import { prepareImageForUpload, validateImageFile } from '../utils/image';
import { errorMessage } from '../utils/errors';
import { FieldError } from './Field';
import { useSwapFocus } from '../hooks/useSwapFocus';

interface ImagePickerProps {
  currentUrl: string | null | undefined;
  renderPreview: (url: string | null | undefined) => ReactNode;
  onUpload: (blob: Blob) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
  disabled?: boolean;
  idPrefix?: string;
  /** Imagen elegida y sin guardar (`blob`, cuando está lista); `null` si no hay ninguna. */
  onPendingChange?: (pending: { blob: Blob | null } | null) => void;
  /** El formulario que lo contiene sube la imagen con su botón: aquí no hay «Guardar imagen». */
  savedByForm?: boolean;
}

/** Imagen elegida y aún sin subir; `blob` llega cuando termina el recorte. */
interface PendingImage {
  blob: Blob | null;
  url: string;
  processing: boolean;
}

/**
 * Selector de imagen con vista previa local inmediata.
 * La selección y la previsualización son locales; la subida solo ocurre al guardar.
 */
export default function ImagePicker({
  currentUrl,
  renderPreview,
  onUpload,
  onRemove,
  disabled = false,
  idPrefix = 'image-picker',
  onPendingChange,
  savedByForm = false,
}: ImagePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const selectionId = useRef(0);
  const [pending, setPending] = useState<PendingImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chooseButton = useRef<HTMLButtonElement>(null);
  // «Guardar imagen», «Descartar» y «Quitar» desaparecen al usarlos.
  useSwapFocus(busy || pending !== null, chooseButton, chooseButton);

  const hasPending = pending !== null;
  const pendingBlob = pending?.blob ?? null;
  useEffect(() => {
    if (!hasPending) return undefined;
    onPendingChange?.({ blob: pendingBlob });
    return () => onPendingChange?.(null);
  }, [hasPending, pendingBlob, onPendingChange]);

  // La URL solo se revoca cuando cambia la selección, se descarta o se desmonta.
  // No depender del objeto pending completo: actualizar el blob tras procesar
  // la imagen no debe invalidar la URL que está usando el <img>.
  useEffect(() => {
    const url = pending?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [pending?.url]);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;

    const currentSelection = ++selectionId.current;
    setError('');
    const problem = validateImageFile(file);
    if (problem) {
      setPending(null);
      setError(problem);
      return;
    }

    // Mostrar el archivo original inmediatamente, sin esperar al recorte/compresión.
    const previewUrl = URL.createObjectURL(file);
    setPending({ blob: null, url: previewUrl, processing: true });

    try {
      const blob = await prepareImageForUpload(file);
      // Si se ha elegido otra imagen mientras se procesaba esta, ignorar el resultado antiguo.
      if (selectionId.current !== currentSelection) return;
      setPending((previous) =>
        previous?.url === previewUrl ? { ...previous, blob, processing: false } : previous,
      );
    } catch (err) {
      if (selectionId.current !== currentSelection) return;
      setPending((previous) => (previous?.url === previewUrl ? null : previous));
      setError(errorMessage(err, 'No se pudo leer la imagen.'));
    }
  };

  const save = async () => {
    if (!pending?.blob || pending.processing || busy) return;
    setBusy(true);
    setError('');
    try {
      await onUpload(pending.blob);
      setPending(null);
    } catch (err) {
      setError(errorMessage(err, 'No se pudo subir la imagen.'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await onRemove();
      setPending(null);
    } catch (err) {
      setError(errorMessage(err, 'No se pudo eliminar la imagen.'));
    } finally {
      setBusy(false);
    }
  };

  const discard = () => {
    selectionId.current += 1;
    setPending(null);
    setError('');
  };

  const shownUrl = pending ? pending.url : currentUrl;
  const inputId = `${idPrefix}-input`;
  const btn = {
    padding: '6px 12px',
    fontSize: '0.8rem',
    fontWeight: 700,
    borderRadius: '8px',
    cursor: disabled || busy ? 'not-allowed' : 'pointer',
  };

  return (
    <div className="flex items-center gap-3.5 flex-wrap">
      <div className="flex flex-col items-center gap-1.5" data-testid={`${idPrefix}-preview`}>
        {renderPreview(shownUrl)}
        {pending && (
          <span className="text-[0.6875rem] font-bold text-[var(--marker-ink)] text-center">
            Vista previa
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2 min-w-0">
        <input
          className="hidden"
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/*"
          onChange={handleFile}
          disabled={disabled || busy}
        />
        <div className="flex gap-2 flex-wrap">
          <button
            ref={chooseButton}
            type="button"
            className="glass-btn"
            onClick={() => inputRef.current?.click()}
            disabled={disabled || busy}
            style={btn}
          >
            {currentUrl || pending ? 'Cambiar imagen' : 'Elegir imagen'}
          </button>
          {pending && (
            <>
              {!savedByForm && (
                <button
                  type="button"
                  className="glass-btn"
                  onClick={save}
                  disabled={disabled || busy || pending.processing || !pending.blob}
                  style={{
                    ...btn,
                    background: 'color-mix(in srgb, var(--marker-ink) 10%, transparent)',
                    border: '1px solid var(--marker-ink)',
                    color: 'var(--marker-ink)',
                  }}
                >
                  {busy
                    ? 'Subiendo…'
                    : pending.processing
                      ? 'Preparando imagen…'
                      : 'Guardar imagen'}
                </button>
              )}
              <button
                type="button"
                className="glass-btn"
                onClick={discard}
                disabled={busy}
                style={btn}
              >
                Descartar
              </button>
            </>
          )}
          {!pending && currentUrl && (
            <button
              type="button"
              className="glass-btn"
              onClick={remove}
              disabled={disabled || busy}
              style={{ ...btn, color: 'var(--miss)', border: '1px solid var(--miss)' }}
            >
              Quitar
            </button>
          )}
        </div>
        {error && <FieldError>{error}</FieldError>}
      </div>
    </div>
  );
}
