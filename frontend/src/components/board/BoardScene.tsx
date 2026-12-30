import './boardScene.css';
import { GameDrawingIn } from './GameArt';

/**
 * La mesa de la liga de juegos: un dado, un meeple, cartas y la libreta de apuntar, con la misma tinta
 * del resto de dibujos de la app. La pared, el canto de madera y el tapete van en CSS, para seguir de lado
 * a lado de la tarjeta. Con una partida en marcha, en medio está ese juego en vez del dado.
 */
export default function BoardScene({ className, game }: { className?: string; game?: string }) {
  return (
    <div className={['board-scene', className].filter(Boolean).join(' ')} aria-hidden="true">
      <svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">
        {/* Cartas en abanico, detrás del dado */}
        <g stroke="#111" strokeWidth="2.4" strokeLinejoin="round">
          <g transform="rotate(-20 150 168)">
            <rect x="136" y="112" width="28" height="42" rx="3.5" fill="#fff" />
            <path d="M150 124 l6 9 -6 9 -6 -9Z" fill="#111" stroke="none" />
          </g>
          <g transform="rotate(2 150 168)">
            <rect x="136" y="108" width="28" height="42" rx="3.5" fill="#fff" />
            <circle cx="150" cy="129" r="6.5" fill="#27a35c" strokeWidth="2" />
          </g>
          <g transform="rotate(24 150 168)">
            <rect x="136" y="112" width="28" height="42" rx="3.5" fill="#e9dcb8" />
            <path d="M143 122 H157 M143 129 H157 M143 136 H152" strokeWidth="1.8" fill="none" />
          </g>
        </g>

        {/* Meeple */}
        <path
          d="M46 98 a9 9 0 0 1 9 9 q0 4 -3 6 q14 3 17 11 q1 5 -6 5 h-6 l8 37 h-13 l-6 -16 l-6 16 h-13 l8 -37 h-6 q-7 0 -6 -5 q3 -8 17 -11 q-3 -2 -3 -6 a9 9 0 0 1 9 -9z"
          fill="#27a35c"
          stroke="#111"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M41 105 q2 -4 6 -4"
          fill="none"
          stroke="#fff"
          strokeOpacity="0.6"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* Dado grande, o el juego que se está jugando */}
        {game ? (
          <GameDrawingIn name={game} x="52" y="70" width="100" height="100" />
        ) : (
          <>
            <g stroke="#111" strokeWidth="3" strokeLinejoin="round">
              <path d="M100 96 L132 110 L100 126 L68 110Z" fill="#fff" />
              <path d="M68 110 L100 126 V166 L68 150Z" fill="#e9dcb8" />
              <path d="M132 110 L100 126 V166 L132 150Z" fill="#fff" />
            </g>
            <g fill="#111">
              <ellipse cx="100" cy="111" rx="5" ry="3" />
              <ellipse cx="78" cy="128" rx="2.8" ry="3.6" />
              <ellipse cx="90" cy="150" rx="2.8" ry="3.6" />
              <ellipse cx="108" cy="134" rx="2.8" ry="3.6" />
              <ellipse cx="116" cy="142" rx="2.8" ry="3.6" />
              <ellipse cx="124" cy="150" rx="2.8" ry="3.6" />
            </g>
          </>
        )}

        {/* Destellos */}
        <g fill="#fff" stroke="#111" strokeWidth="1.4" strokeLinejoin="round">
          <path
            transform="translate(140 88)"
            d="M0 -7 Q1 -1 7 0 Q1 1 0 7 Q-1 1 -7 0 Q-1 -1 0 -7Z"
          />
          <path
            transform="translate(72 86) scale(0.7)"
            d="M0 -7 Q1 -1 7 0 Q1 1 0 7 Q-1 1 -7 0 Q-1 -1 0 -7Z"
          />
        </g>

        {/* Sobre el tapete: la libreta de apuntar, el lápiz y un dado pequeño */}
        <g stroke="#111" strokeWidth="2" strokeLinejoin="round">
          <g transform="rotate(-7 96 187)">
            <rect x="80" y="176" width="32" height="20" rx="2" fill="#fff" />
            <path d="M85 182 H107 M85 187 H107 M85 192 H99" strokeWidth="1.3" fill="none" />
          </g>
          <g transform="rotate(14 128 188)">
            <path d="M116 185 H138 L144 188 L138 191 H116Z" fill="#f0c94c" />
            <path d="M138 185 V191" strokeWidth="1.4" />
          </g>
          <g transform="rotate(12 166 186)">
            <rect x="158" y="178" width="16" height="16" rx="3.5" fill="#fff" />
            <circle cx="162.5" cy="182.5" r="1.5" fill="#111" stroke="none" />
            <circle cx="169.5" cy="189.5" r="1.5" fill="#111" stroke="none" />
          </g>
        </g>
      </svg>
    </div>
  );
}
