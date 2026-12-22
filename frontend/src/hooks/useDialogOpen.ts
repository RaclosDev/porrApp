import { useSyncExternalStore } from 'react';
import { isDialogOpen, subscribeDialogs } from '../services/dialogHistory';

/** Hay algún diálogo u hoja abiertos. */
export function useDialogOpen(): boolean {
  return useSyncExternalStore(subscribeDialogs, isDialogOpen, () => false);
}
