import { useSyncExternalStore } from 'react';

const query = () => window.matchMedia?.('(orientation: portrait)');

/** Si el móvil está de pie. */
export const usePortrait = () =>
  useSyncExternalStore(
    (changed) => {
      const media = query();
      media?.addEventListener?.('change', changed);
      return () => media?.removeEventListener?.('change', changed);
    },
    () => query()?.matches ?? true,
  );
