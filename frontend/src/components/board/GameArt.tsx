import type { ReactNode, SVGProps } from 'react';
import './boardMatch.css';
import './boardSetup.css';
import { gameLook, type GameDrawing, type GameLook } from './gameLook';

const INK = '#111';
const CREAM = '#fff6df';

/** Trazo de tinta y relleno plano, como el resto de dibujos de la app. Caja de 48 × 48. */
const DRAWINGS: Record<GameDrawing, ReactNode> = {
  hexes: (
    <>
      <path d="M24 5l9 5v10l-9 5-9-5V10z" fill="#e8b23a" />
      <path d="M15 20l9 5v10l-9 5-9-5V25z" fill="#5da35f" />
      <path d="M33 20l9 5v10l-9 5-9-5V25z" fill="#c9573c" />
      <path d="M20 15l4-4 4 4v4h-8z" fill={CREAM} />
    </>
  ),
  spanishCard: (
    <>
      <rect
        x="8"
        y="8"
        width="21"
        height="31"
        rx="3"
        fill="#c9573c"
        transform="rotate(-12 18 24)"
      />
      <rect x="18" y="8" width="22" height="33" rx="3" fill={CREAM} transform="rotate(8 29 24)" />
      <circle cx="29" cy="24.5" r="7" fill="#e8b23a" />
      <circle cx="29" cy="24.5" r="2.6" fill={CREAM} />
    </>
  ),
  cards: (
    <>
      <rect
        x="7"
        y="9"
        width="21"
        height="30"
        rx="3"
        fill="#4d7fd1"
        transform="rotate(-14 17 24)"
      />
      <rect x="19" y="8" width="22" height="32" rx="3" fill={CREAM} transform="rotate(9 30 24)" />
      <path
        d="M30 17c4 4 7 6 7 9.5a3.5 3.5 0 01-6 2.5l1.5 4h-5l1.5-4a3.5 3.5 0 01-6-2.5c0-3.5 3-5.5 7-9.5z"
        fill={INK}
        stroke="none"
      />
    </>
  ),
  virus: (
    <>
      <path d="M24 4v8M24 36v8M4 24h8M36 24h8M10 10l6 6M32 32l6 6M38 10l-6 6M16 32l-6 6" />
      <circle cx="24" cy="24" r="13" fill="#c9573c" />
      <circle cx="19.5" cy="22" r="3" fill={CREAM} />
      <circle cx="28.5" cy="22" r="3" fill={CREAM} />
      <path d="M19 30q5-3 10 0" fill="none" />
    </>
  ),
  globe: (
    <>
      <circle cx="24" cy="23" r="16" fill={CREAM} />
      <path
        d="M11 14c6-1 9 2 8 6s-5 4-6 8c-3-1-5-4-5-7zM27 8c5 1 9 4 11 8-3 3-8 2-9-1s-4-4-2-7zM26 26c5-2 9 0 11 3-2 4-6 7-10 8-2-4-4-8-1-11z"
        fill="#5da35f"
      />
      <path d="M16 44h16" />
    </>
  ),
  domino: (
    <g transform="rotate(18 24 24)">
      <rect x="14" y="5" width="20" height="38" rx="4" fill={CREAM} />
      <path d="M14 24h20" />
      <g fill={INK} stroke="none">
        <circle cx="19" cy="10.5" r="2.2" />
        <circle cx="29" cy="18.5" r="2.2" />
        <circle cx="24" cy="14.5" r="2.2" />
        <circle cx="19" cy="29.5" r="2.2" />
        <circle cx="29" cy="29.5" r="2.2" />
        <circle cx="19" cy="37.5" r="2.2" />
        <circle cx="29" cy="37.5" r="2.2" />
      </g>
    </g>
  ),
  die: (
    <>
      <path d="M24 5l17 8.5L24 22 7 13.5z" fill={CREAM} />
      <path d="M7 13.5L24 22v21L7 34.5z" fill="#e0c88f" />
      <path d="M41 13.5L24 22v21l17-8.5z" fill="#fff" />
      <g fill={INK} stroke="none">
        <ellipse cx="24" cy="13.5" rx="3" ry="1.8" />
        <ellipse cx="12.5" cy="22" rx="1.7" ry="2.3" />
        <ellipse cx="18.5" cy="34" rx="1.7" ry="2.3" />
        <ellipse cx="28.5" cy="26" rx="1.7" ry="2.3" />
        <ellipse cx="32.5" cy="28.5" rx="1.7" ry="2.3" />
        <ellipse cx="36.5" cy="31" rx="1.7" ry="2.3" />
      </g>
    </>
  ),
  meeple: (
    <path
      d="M24 5a6.5 6.5 0 016 9c9 2 13 5 13 8.5 0 3-4 3-9 2.5l6 17H28l-4-9-4 9H8l6-17c-5 .5-9 .5-9-2.5C5 19 9 16 18 14a6.5 6.5 0 016-9z"
      fill="#c9573c"
    />
  ),
  knight: (
    <>
      <path
        d="M13 38c0-9 8-11 8-17-4 2-6 5-10 4-2-1-2-4 0-6l8-10 1-4 5 4c9 1 13 9 11 29z"
        fill={CREAM}
      />
      <path d="M10 38h28v5H10z" fill="#8a5a34" />
      <circle cx="22" cy="15.5" r="1.6" fill={INK} stroke="none" />
    </>
  ),
  letter: (
    <g transform="rotate(-7 24 24)">
      <rect x="8" y="8" width="32" height="32" rx="5" fill={CREAM} />
      <path d="M17 33l7-19 7 19M19.5 27h9" strokeWidth="3.6" fill="none" />
    </g>
  ),
  tiles: (
    <>
      <rect x="6" y="6" width="17" height="17" rx="2.5" fill={CREAM} />
      <rect x="25" y="6" width="17" height="17" rx="2.5" fill="#c9573c" />
      <rect x="6" y="25" width="17" height="17" rx="2.5" fill="#e8b23a" />
      <rect x="25" y="25" width="17" height="17" rx="2.5" fill="#3f6fc0" />
      <path d="M14.5 9.5l5 5-5 5-5-5zM33.5 28.5l5 5-5 5-5-5z" fill="#e8b23a" />
    </>
  ),
  train: (
    <>
      <path d="M6 20h22v15H6z" fill="#3f6fc0" />
      <path d="M26 9h15v26H26z" fill={CREAM} />
      <path d="M30 14h7v7h-7z" fill="#84b4f5" />
      <path d="M10 20v-8h7v8" fill={INK} />
      <circle cx="13" cy="36" r="5" fill="#e8b23a" />
      <circle cx="34" cy="36" r="5" fill="#e8b23a" />
    </>
  ),
  bomb: (
    <>
      <circle cx="21" cy="28" r="15" fill="#33363d" />
      <path d="M30 15l4 4M32 17c3-6 8-5 9-1" fill="none" />
      <path d="M41 8l1 4 4 1-4 2-1 4-2-4-4-2 4-1z" fill="#e8b23a" />
      <path d="M12 26c1-4 3-6 6-7" stroke="#fff" fill="none" />
    </>
  ),
  wolf: (
    <>
      <path d="M7 6l11 8h12l11-8-1 20-9 8-7 9-7-9-9-8z" fill="#7c8492" />
      <path d="M17 32l7 11 7-11-7-7z" fill={CREAM} />
      <path d="M14 22l6 2M34 22l-6 2" />
      <path d="M21.5 35h5l-2.5 3z" fill={INK} />
    </>
  ),
  fish: (
    <>
      <rect x="6" y="24" width="36" height="15" rx="7" fill="#fff" />
      <path d="M5 25c2-11 11-15 21-14 9 1 15 6 17 14-10 4-28 4-38 0z" fill="#f28a4b" />
      <path d="M15 14l5 12M25 12l5 14" stroke={CREAM} strokeWidth="2.6" />
    </>
  ),
  coin: (
    <>
      <ellipse cx="18" cy="36" rx="12" ry="6" fill="#e8b23a" />
      <ellipse cx="18" cy="30" rx="12" ry="6" fill="#e8b23a" />
      <circle cx="29" cy="18" r="13" fill="#ffd566" />
      <path d="M29 10.5l2.4 5 5.4.7-4 3.8 1 5.4-4.8-2.7-4.8 2.7 1-5.4-4-3.8 5.4-.7z" fill={CREAM} />
    </>
  ),
  sword: (
    <>
      <path d="M24 5l16 5c1 16-4 27-16 33C12 37 7 26 8 10z" fill="#3f6fc0" />
      <path d="M24 9l3 4v16h-6V13z" fill={CREAM} />
      <path d="M16 29h16v4H16zM22 33h4v6h-4z" fill="#e8b23a" />
    </>
  ),
  spell: (
    <>
      <rect x="10" y="5" width="28" height="38" rx="4" fill="#4a3b78" />
      <path d="M24 11l3.5 8.5L36 23l-8.5 3.5L24 35l-3.5-8.5L12 23l8.5-3.5z" fill="#ffd566" />
      <circle cx="31" cy="36" r="1.5" fill={CREAM} stroke="none" />
      <circle cx="16" cy="12" r="1.5" fill={CREAM} stroke="none" />
    </>
  ),
  target: (
    <>
      <circle cx="22" cy="26" r="17" fill={CREAM} />
      <circle cx="22" cy="26" r="11" fill="#5da35f" />
      <circle cx="22" cy="26" r="5" fill="#c9573c" />
      <path d="M22 26L38 10M36 5l1 6 6 1-4 4-6-1-1-6z" fill="#e8b23a" />
    </>
  ),
  ball: (
    <>
      <circle cx="24" cy="24" r="18" fill="#fff" />
      <path d="M24 16l8 6-3 9H19l-3-9z" fill={INK} />
      <path d="M24 16V6M32 22l9-3M29 31l6 8M19 31l-6 8M16 22l-9-3" />
    </>
  ),
  pin: (
    <>
      <path
        d="M17 5c5-2 9 1 8 7-1 5 6 10 5 20-.5 5-2 8-4 10H14c-2-2-4-5-4-10-1-10 6-15 5-20-.5-3 0-6 2-7z"
        fill="#fff"
      />
      <path d="M14.5 14h11M14 18h12.5" stroke="#c9573c" strokeWidth="2.6" />
      <circle cx="35" cy="34" r="9" fill="#3f4a63" />
      <g fill="#fff" stroke="none">
        <circle cx="33" cy="30" r="1.5" />
        <circle cx="37" cy="30" r="1.5" />
        <circle cx="35" cy="33.5" r="1.5" />
      </g>
    </>
  ),
  pad: (
    <>
      <path
        d="M14 14h20c7 0 10 8 10 16 0 7-6 8-10 2l-1-2H15l-1 2c-4 6-10 5-10-2 0-8 3-16 10-16z"
        fill={CREAM}
      />
      <path d="M15 18v8M11 22h8" strokeWidth="3.2" />
      <circle cx="31" cy="24" r="2.3" fill="#5da35f" />
      <circle cx="36" cy="20" r="2.3" fill="#c9573c" />
    </>
  ),
  clock: (
    <>
      <path d="M20 4h8v6h-8z" fill="#c9573c" />
      <circle cx="24" cy="27" r="16" fill={CREAM} />
      <path d="M24 17v10l7 4" fill="none" strokeWidth="3" />
      <path d="M36 11l4 4" strokeWidth="3" />
    </>
  ),
  mic: (
    <>
      <path d="M21 25L9 40l-3-3 15-12z" fill="#33363d" />
      <circle cx="30" cy="17" r="12" fill="#cfd4dd" />
      <path d="M22 9l16 16M38 9L22 25M30 5v24M18 17h24" strokeWidth="1.3" />
    </>
  ),
  planet: (
    <>
      <circle cx="24" cy="24" r="13" fill="#c9573c" />
      <circle cx="20" cy="19" r="3" fill="#e39a6c" />
      <circle cx="28" cy="29" r="2" fill="#e39a6c" />
      <path d="M12 28C4 34 3 38 7 38c8 0 34-18 34-26 0-3-5-2-10 1" fill="none" strokeWidth="2.6" />
    </>
  ),
  leaf: (
    <>
      <path d="M8 40C4 20 18 7 41 7c1 23-10 36-29 29z" fill="#3f8f55" />
      <path d="M7 42C14 30 22 22 33 15M18 28v-9M18 28h10" fill="none" />
    </>
  ),
  castle: (
    <>
      <path d="M8 42V14h6v5h6v-5h8v5h6v-5h6v28z" fill={CREAM} />
      <path d="M19 42V32a5 5 0 0110 0v10z" fill="#8a5a34" />
      <path d="M24 14V4l9 3.5-9 3.5" fill="#c9573c" />
    </>
  ),
  mug: (
    <>
      <path d="M33 20h5a4 4 0 014 4v7a4 4 0 01-4 4h-5" fill="none" strokeWidth="3" />
      <path d="M10 14h23v28H10z" fill="#ffd566" />
      <path
        d="M7 15c-1-5 4-7 7-5 2-5 10-5 12 0 5-2 10 1 9 5-1 3-5 4-7 2-3 3-8 3-10 0-4 3-10 2-11-2z"
        fill="#fff"
      />
      <path d="M17 24v12M25 24v12" />
    </>
  ),
  ship: (
    <>
      <path d="M22 5v25H8C9 20 14 11 22 5z" fill={CREAM} />
      <path d="M26 10c7 5 11 12 12 20H26z" fill="#c9573c" />
      <path d="M5 33h38c-2 6-5 9-9 9H14c-4 0-7-3-9-9z" fill="#8a5a34" />
    </>
  ),
  pencil: (
    <>
      <rect x="7" y="8" width="26" height="34" rx="3" fill="#fff" />
      <path d="M13 17h14M13 24h9M13 31h6" />
      <path d="M39 10l5 5-17 19-7 3 2-8z" fill="#c9573c" />
    </>
  ),
  speech: (
    <>
      <path
        d="M8 6h22a4 4 0 014 4v11a4 4 0 01-4 4H17l-8 7v-7H8a4 4 0 01-4-4V10a4 4 0 014-4z"
        fill="#fff"
      />
      <path d="M38 17h2a4 4 0 014 4v11a4 4 0 01-4 4v6l-7-6H22a4 4 0 01-4-4" fill="#ffd566" />
      <path d="M13 15.5h.1M19 15.5h.1M25 15.5h.1" strokeWidth="4" />
    </>
  ),
  bug: (
    <>
      <path d="M8 15l7 5M40 15l-7 5M5 28h9M43 28h-9M9 41l7-6M39 41l-7-6M19 11l-4-7M29 11l4-7" />
      <circle cx="24" cy="14" r="7" fill="#33363d" />
      <ellipse cx="24" cy="29" rx="12" ry="14" fill="#c9573c" />
      <path d="M24 15v28" />
      <g fill={INK} stroke="none">
        <circle cx="18.5" cy="25" r="2.4" />
        <circle cx="29.5" cy="25" r="2.4" />
        <circle cx="19.5" cy="34" r="2.4" />
        <circle cx="28.5" cy="34" r="2.4" />
      </g>
    </>
  ),
};

/** El dibujo propio del juego o, si no tiene, el de su familia. */
const drawn = ({ mark, drawing }: GameLook) =>
  mark?.map(([fill, path, width], index) => (
    <path key={index} d={path} fill={fill || 'none'} strokeWidth={width} />
  )) ?? DRAWINGS[drawing];

/** Solo el dibujo, para meterlo en otra ilustración con su sitio y su tamaño. */
export const GameDrawingIn = ({ name, ...box }: { name: string } & SVGProps<SVGSVGElement>) => (
  <svg
    viewBox="0 0 48 48"
    fill="none"
    stroke={INK}
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    {...box}
  >
    {drawn(gameLook(name))}
  </svg>
);

/** La ficha de un juego: su dibujo sobre su color. El nombre va siempre escrito al lado. */
export default function GameArt({ name, size = 44 }: { name: string; size?: number }) {
  const look = gameLook(name);
  return (
    <span className="board-art" style={{ width: size, height: size, background: look.color }}>
      <svg
        viewBox="0 0 48 48"
        aria-hidden="true"
        fill="none"
        stroke={INK}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {drawn(look)}
      </svg>
    </span>
  );
}
