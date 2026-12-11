import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Qué botón de copiar acaba de copiar (O9): durante 2 s ese botón dice «Copiado» con un ✓ que
 * aparece girando (clase icon-swap de motion.css), además del aviso.
 */
export function useCopiedFlag<K extends string = string>(ms = 2000) {
  const [copied, setCopied] = useState<K | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flag = useCallback(
    (key: K) => {
      setCopied(key);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), ms);
    },
    [ms],
  );
  return [copied, flag] as const;
}
