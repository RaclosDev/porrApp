import { useEffect, useRef, useState } from 'react';

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/** Tiempo tras montar en el que los cambios son de la carga, no del usuario. */
const SETTLE_MS = 1000;

/**
 * Solo se cuenta en navegadores con Web Animations y sin movimiento reducido. Los muy viejos (y
 * jsdom, en los tests) enseñan el valor nuevo directamente.
 */
const canAnimate = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  typeof Element.prototype.animate === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)')?.matches;

/**
 * Valor que se ve mientras un número pasa del anterior al nuevo (T03). La primera vez enseña el
 * valor tal cual: solo se cuenta cuando cambia, que es cuando el cambio dice algo (puntos tras
 * una jornada, el bote tras una recompra).
 */
function useAnimatedNumber(value: number, duration = 600) {
  const [shown, setShown] = useState(value);
  // Lo que se ve ahora: si el valor cambia a mitad de la cuenta, sigue desde ahí sin saltar.
  const current = useRef(value);
  // Al entrar en una pantalla los números se ajustan mientras llegan los datos (todos los partidos
  // «sin predecir» hasta que cargan tus predicciones, y luego 0). Eso no es un cambio que contar:
  // durante el primer segundo se enseña el valor nuevo directamente.
  const mountedAt = useRef(0);
  useEffect(() => {
    mountedAt.current = performance.now();
  }, []);
  useEffect(() => {
    const start = current.current;
    if (start === value) return;
    const settling = performance.now() - mountedAt.current < SETTLE_MS;
    if (settling || !canAnimate() || document.visibilityState === 'hidden') {
      current.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      current.current = start + (value - start) * easeOut(progress);
      setShown(current.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  // Sin animación se enseña el valor nuevo ya en este render, sin esperar al efecto.
  return canAnimate() ? shown : value;
}

interface AnimatedNumberProps {
  value: number;
  /** Cómo se escribe el número (euros, decimales…). Por defecto, entero redondeado. */
  format?: (value: number) => string;
  duration?: number;
  className?: string;
}

/**
 * Número que cuenta del valor anterior al nuevo. Los lectores de pantalla solo leen el valor final:
 * la cuenta va oculta para ellos.
 */
export default function AnimatedNumber({
  value,
  format = (n) => String(Math.round(n)),
  duration,
  className,
}: AnimatedNumberProps) {
  const shown = useAnimatedNumber(value, duration);
  const classes = `tabular-nums${className ? ` ${className}` : ''}`;
  if (shown === value) return <span className={classes}>{format(value)}</span>;
  return (
    <span className={classes}>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}
