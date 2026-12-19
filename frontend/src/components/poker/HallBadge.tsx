import { useId } from 'react';

/**
 * Insignias del Hall of Fame: una medalla hexagonal oscura con filo dorado y, dentro, la ilustración
 * del título. Los títulos que aún no tienen la suya llevan el emoji de «pronto».
 */
const INNER = 'M24 7 38.3 15.2v17.6L24 41 9.7 32.8V15.2Z';

/** Títulos que ya tienen ilustración propia, con el fondo de su medalla. */
const ART: Record<string, string | undefined> = {
  buffett: '#f3efe4',
  capo: '#f3efe4',
  fenix: '#fff1d0',
  lazaro: '#2f3d5c',
  bolsillo: '#f3efe4',
  llamas: '#fff1d0',
  banca: '#f6d98a',
  pelotazo: '#ffffff',
  medallero: '#ffffff',
  fijo: '#f3efe4',
  pupas: '#f6ecd2',
  burbuja: '#dff1fb',
  ironman: '#f3efe4',
};

export function hallBadgeHasArt(id: string) {
  return id in ART;
}

export default function HallBadge({
  id,
  size = 28,
  className,
}: {
  id: string;
  size?: number;
  className?: string;
}) {
  const clip = useId();
  const art = ART[id];
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <clipPath id={clip}>
        <path d={INNER} />
      </clipPath>
      <path
        d="M24 3.5 41.5 13.5v21L24 44.5 6.5 34.5v-21Z"
        fill="#232938"
        stroke="#f2b632"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {art ? (
        <g clipPath={`url(#${clip})`}>
          <rect x="9" y="7" width="30" height="34" fill={art} />
          <image href={`/poker/insignias/${id}.webp`} x="7" y="7" width="34" height="34" />
        </g>
      ) : (
        // Fondo claro: en iOS y Android el emoji es negro y sobre la medalla oscura no se vería.
        <>
          <path d={INNER} fill="#f3efe4" />
          <text x="24" y="25" fontSize="17" textAnchor="middle" dominantBaseline="central">
            🔜
          </text>
        </>
      )}
      <path d={INNER} fill="none" stroke="#f2b632" strokeWidth=".8" opacity=".6" />
    </svg>
  );
}
