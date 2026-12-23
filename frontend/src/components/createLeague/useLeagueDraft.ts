import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DraftContext } from './draft/competitions';
import { emptyDraft, type LeagueDraft } from './draft/leagueDraft';
import { defaultLockMode } from './draft/lock';
import { normalizeDraft } from './draft/normalizeDraft';
import { clearStoredDraft, readStoredDraft, storeDraft } from './draft/storage';
import type { StepErrors } from './draft/validation';

const EMPTY = JSON.stringify(emptyDraft());

/**
 * Borrador de la liga que se está creando. Vive en el dispositivo: ir hacia atrás, recargar o
 * volver otro día no pierde lo elegido. Con las competiciones cargadas se mantiene coherente.
 */
export function useLeagueDraft(ctx: DraftContext | null) {
  const [draft, setDraft] = useState<LeagueDraft>(readStoredDraft);

  useEffect(() => {
    if (JSON.stringify(draft) === EMPTY) clearStoredDraft();
    else storeDraft(draft);
  }, [draft]);

  // Lo guardado puede apuntar a una competición o un cierre que ya no existen, o venir de antes del
  // paso de deporte: se lee ya coherente, en el mismo render en que llegan las competiciones.
  const view = useMemo(() => (ctx ? normalizeDraft(draft, ctx) : draft), [draft, ctx]);

  const update = useCallback(
    (patch: Partial<LeagueDraft>) =>
      setDraft((prev) => {
        if (!ctx) return { ...prev, ...patch };
        // Un cierre que nadie ha elegido sigue al modo nuevo: el habitual de antes puede no ser el suyo.
        const before = normalizeDraft(prev, ctx);
        const usualLock = before.lockMode === defaultLockMode(before, ctx);
        return normalizeDraft({ ...prev, ...(usualLock && { lockMode: null }), ...patch }, ctx);
      }),
    [ctx],
  );

  const reset = useCallback(() => {
    clearStoredDraft();
    setDraft(emptyDraft());
  }, []);

  /** Devuelve un borrador guardado antes (deshacer «Empezar de nuevo»). */
  const restore = useCallback((previous: LeagueDraft) => setDraft(previous), []);

  return { draft: view, update, reset, restore };
}

type DraftUpdate = ReturnType<typeof useLeagueDraft>['update'];

/** Lo que recibe cada paso del asistente. */
export interface StepProps {
  draft: LeagueDraft;
  update: DraftUpdate;
  errors: StepErrors;
  /** Elige con un toque y sigue al paso siguiente. */
  pick?: DraftUpdate;
  ctx: DraftContext;
}
