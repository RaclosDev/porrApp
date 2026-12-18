import type { ReactNode } from 'react';

/**
 * Insignias del Hall of Fame: una medalla hexagonal ámbar común y, dentro, un dibujo propio de
 * cada título. Dos colores planos (ámbar y tinta marrón), así se leen igual sobre fondo claro y
 * oscuro y aguantan desde 18 px.
 */
const INK = '#3a2603';

const stroke = {
  fill: 'none',
  stroke: INK,
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const glyphs: Record<string, ReactNode> = {
  // Una chincheta: siempre clavado en la mesa.
  fijo: (
    <g {...stroke}>
      <circle cx="16" cy="12.5" r="4" fill={INK} />
      <path d="M16 17v7" />
    </g>
  ),
  // Línea que sube con su flecha: el rendimiento.
  buffett: (
    <g {...stroke}>
      <path d="M9 21l5-5 3 3 6-7" />
      <path d="M18.5 12H23v4.5" />
    </g>
  ),
  // La llama de la racha.
  llamas: (
    <path
      d="M16 7c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.4 1 2 1.8 2.2C14 12 14.6 9.5 16 7Z"
      fill={INK}
    />
  ),
  // La burbuja con su corona.
  burbuja: (
    <g {...stroke}>
      <circle cx="16" cy="19.5" r="5" />
      <path d="M10 13.5 11 7.5l3 3 2-3.5 2 3.5 3-3 1 6Z" fill={INK} />
    </g>
  ),
  // El podio de verdad: segundo, primero y tercero.
  medallero: (
    <g fill={INK}>
      <rect x="8" y="16" width="5" height="7" rx="1" />
      <rect x="13.5" y="11" width="5" height="12" rx="1" />
      <rect x="19" y="18" width="5" height="5" rx="1" />
    </g>
  ),
  // El pájaro que renace con las alas abiertas.
  fenix: (
    <path
      d="M16 24.5 13 19.5C10.5 18.5 8.5 15 8 9.5c3 1.5 5.5 2.5 8 5.5 2.5-3 5-4 8-5.5-.5 5.5-2.5 9-5 10Z"
      fill={INK}
    />
  ),
  // Un bolsillo abierto por abajo: las monedas se caen.
  bolsillo: (
    <g {...stroke}>
      <path d="M10.5 8.5h11M10.5 8.5v8M21.5 8.5v8" />
      <circle cx="13" cy="21.5" r="1.8" fill={INK} />
      <circle cx="19" cy="21.5" r="1.8" fill={INK} />
    </g>
  ),
  // El sombrero del jefe.
  capo: (
    <g {...stroke}>
      <path d="M7.5 20h17" />
      <path d="M11 20v-6c0-2 2.5-3.5 5-3.5s5 1.5 5 3.5v6" fill={INK} />
    </g>
  ),
  // El banco: tejado, columnas y suelo.
  banca: (
    <g {...stroke}>
      <path d="M8.5 13.5 16 8.5l7.5 5Z" fill={INK} />
      <path d="M11.5 16v5M16 16v5M20.5 16v5M8.5 23.5h15" />
    </g>
  ),
  // Resucita: la lápida con una flecha que sube.
  lazaro: (
    <g {...stroke}>
      <path d="M10.5 24V14a5.5 5.5 0 0 1 11 0v10Z" />
      <path d="M16 20.5v-6M13.5 17l2.5-2.5 2.5 2.5" />
    </g>
  ),
  // El pelotazo: un estallido.
  pelotazo: (
    <g {...stroke}>
      <path d="M16 6.5v4M16 21.5v4M6.5 16h4M21.5 16h4M9.3 9.3l2.8 2.8M19.9 19.9l2.8 2.8M22.7 9.3l-2.8 2.8M12.1 19.9l-2.8 2.8" />
      <circle cx="16" cy="16" r="2.2" fill={INK} />
    </g>
  ),
  // Hierro: la mancuerna del que no falta nunca.
  ironman: (
    <g {...stroke}>
      <path d="M11.5 16h9" />
      <rect x="7.5" y="11.5" width="4" height="9" rx="1" fill={INK} />
      <rect x="20.5" y="11.5" width="4" height="9" rx="1" fill={INK} />
    </g>
  ),
};

export default function HallBadge({
  id,
  size = 28,
  className,
}: {
  id: string;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        d="M16 2.5 27.5 9v14L16 29.5 4.5 23V9Z"
        fill="#f2b632"
        stroke="#b8821a"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {glyphs[id]}
    </svg>
  );
}
