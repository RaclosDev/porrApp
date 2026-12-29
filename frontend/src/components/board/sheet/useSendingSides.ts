import { useState } from 'react';

/** Los lados con un toque de camino: solo se apaga su botón, y el toque al de al lado no se pierde. */
export function useSendingSides() {
  const [sides, setSides] = useState<number[]>([]);
  return {
    has: (sideId: number) => sides.includes(sideId),
    run: async (sideId: number, send: () => Promise<boolean>) => {
      setSides((current) => [...current, sideId]);
      const ok = await send();
      setSides((current) => current.filter((id) => id !== sideId));
      return ok;
    },
  };
}
