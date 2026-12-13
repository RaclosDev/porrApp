import { useEffect } from 'react';

/** Mientras el componente está en pantalla (un diálogo, una hoja), la página de debajo no se desplaza. */
export function useBodyScrollLock() {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);
}
