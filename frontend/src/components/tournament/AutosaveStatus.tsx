import { Check } from 'lucide-react';

/**
 * Estado del autoguardado («Guardando…», «Guardado» o «Sin enviar» si no hay red). Al cambiar de uno a otro el texto se
 * desvanece (la `key` repite la entrada) y el ✓ aparece girando.
 */
export default function AutosaveStatus({ state }: { state: 'saving' | 'saved' | 'unsent' | null }) {
  if (!state) return null;
  return (
    <span key={state} className="content-in inline-flex items-center gap-1 align-top">
      {state === 'saved' ? (
        <>
          <span className="icon-swap inline-flex" aria-hidden="true">
            <Check size={14} />
          </span>
          <span>Guardado</span>
        </>
      ) : state === 'unsent' ? (
        'Sin enviar'
      ) : (
        'Guardando…'
      )}
    </span>
  );
}
