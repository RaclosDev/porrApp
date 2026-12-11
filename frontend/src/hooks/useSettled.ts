import { useEffect, useRef, useState } from 'react';

/** Tiempo tras montar en el que lo que cambia es la carga de datos, no algo que haya hecho nadie. */
const SETTLE_MS = 800;

/**
 * Al entrar en una pantalla los datos llegan y la recolocan (la jornada actual, el cuadro guardado,
 * el nivel de ciegas). Eso no debe animarse como si fuera un cambio. `useSettledRef` sirve dentro
 * de efectos; `useSettled`, durante el render.
 */
export function useSettledRef(ms = SETTLE_MS) {
  const settled = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      settled.current = true;
    }, ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return settled;
}

export function useSettled(ms = SETTLE_MS) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return settled;
}
