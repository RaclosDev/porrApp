import { useMemo, useSyncExternalStore } from 'react';
import { draftInFlight, onDraftsChange, readRaceDrafts } from '../services/pendingDrafts';
import { safeLocal } from '../services/safeStorage';
import { draftKey } from '../utils/drafts';

/** La predicción de un Gran Premio que falta por enviar, si la hay, y si se está enviando ahora. */
export function useRaceDraft(groupId: string, user: string, gpId: number) {
  const key = draftKey('race', groupId, user);
  const raw = useSyncExternalStore(onDraftsChange, () => safeLocal.getItem(key));
  const sending = useSyncExternalStore(onDraftsChange, () => Boolean(draftInFlight(key)));
  const pick = useMemo(() => readRaceDrafts(raw)[gpId]?.pick ?? null, [raw, gpId]);
  return { pick, sending };
}
