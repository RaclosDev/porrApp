import { useId, type ReactNode } from 'react';
import { Plus, Spade, UserRound } from 'lucide-react';

export type EmptyIllustrationKind = 'league' | 'ranking' | 'history' | 'stats' | 'closing';

/*
 * Dibujos de los estados vacíos: un objeto de la app por pantalla (cromos, podio, cartas, fichas,
 * candado), con el trazo fijo en píxeles para que no se pierda al encoger. Los colores salen de las
 * variables --il-* de empty-illustration.css, así que siguen el tema claro u oscuro.
 */

const LINE = {
  stroke: 'var(--il-line)',
  strokeWidth: 1,
  vectorEffect: 'non-scaling-stroke',
} as const;
const INK = {
  stroke: 'var(--il-stroke)',
  strokeWidth: 1.5,
  vectorEffect: 'non-scaling-stroke',
  strokeLinejoin: 'round',
} as const;
const ACCENT = {
  stroke: 'var(--il-accent)',
  strokeWidth: 1.5,
  vectorEffect: 'non-scaling-stroke',
} as const;

/** Icono de lucide colocado dentro del dibujo (cuadro de `size` con esquina en x, y). */
function Glyph({
  icon: Icon,
  x,
  y,
  size,
  color,
}: {
  icon: typeof Plus;
  x: number;
  y: number;
  size: number;
  color: string;
}) {
  return <Icon x={x} y={y} width={size} height={size} color={color} strokeWidth={2} />;
}

/** Cromo de un amigo: avatar y su nombre como barra. */
function FriendCard({ x, angle }: { x: number; angle: number }) {
  return (
    <g transform={`rotate(${angle} ${x + 20} 64)`}>
      <rect x={x} y={38} width={40} height={52} rx={7} fill="var(--il-surface)" {...LINE} />
      <circle cx={x + 20} cy={57} r={9} fill="var(--il-fill-soft)" {...LINE} />
      <Glyph icon={UserRound} x={x + 14} y={51} size={12} color="var(--il-stroke-soft)" />
      <rect x={x + 10} y={73} width={20} height={4} rx={2} fill="var(--il-fill)" />
    </g>
  );
}

function League({ shadow }: { shadow: string }) {
  return (
    <>
      <FriendCard x={18} angle={-9} />
      <FriendCard x={102} angle={9} />
      <rect
        x={55}
        y={24}
        width={50}
        height={66}
        rx={8}
        fill="var(--il-surface)"
        filter={`url(#${shadow})`}
        {...INK}
      />
      <circle cx={80} cy={50} r={13} fill="none" strokeDasharray="3 3" {...ACCENT} />
      <Glyph icon={Plus} x={72} y={42} size={16} color="var(--il-accent)" />
      <rect x={66} y={73} width={28} height={4} rx={2} fill="var(--il-fill)" />
    </>
  );
}

/** Podio con dos amigos y el primer puesto libre, que es el tuyo. */
function Ranking({ shadow }: { shadow: string }) {
  const avatar = (cx: number, cy: number) => (
    <>
      <circle cx={cx} cy={cy} r={9} fill="var(--il-fill-soft)" {...LINE} />
      <Glyph icon={UserRound} x={cx - 6} y={cy - 6} size={12} color="var(--il-stroke-soft)" />
    </>
  );
  const pips = (cx: number, y: number, n: number) =>
    Array.from({ length: n }, (_, i) => (
      <circle
        key={i}
        cx={cx + (i - (n - 1) / 2) * 6}
        cy={y}
        r={1.8}
        fill={n === 1 ? 'var(--il-accent)' : 'var(--il-line)'}
      />
    ));
  return (
    <>
      <rect x={22} y={70} width={38} height={30} rx={3} fill="var(--il-surface)" {...INK} />
      <rect x={100} y={78} width={38} height={22} rx={3} fill="var(--il-surface)" {...INK} />
      <rect
        x={60}
        y={58}
        width={40}
        height={42}
        rx={3}
        fill="var(--il-surface)"
        filter={`url(#${shadow})`}
        {...INK}
      />
      {pips(41, 84, 2)}
      {pips(80, 74, 1)}
      {pips(119, 89, 3)}
      {avatar(41, 57)}
      {avatar(119, 65)}
      <circle cx={80} cy={41} r={11} fill="none" strokeDasharray="3 3" {...ACCENT} />
      <Glyph icon={Plus} x={73} y={34} size={14} color="var(--il-accent)" />
      <path d="M12 100.5h136" fill="none" {...LINE} />
    </>
  );
}

/** Carta de póker boca arriba con la pica, o boca abajo con el dorso tramado. */
function Card({
  x,
  y,
  angle,
  faceUp,
  filter,
}: {
  x: number;
  y: number;
  angle: number;
  faceUp?: boolean;
  filter?: string;
}) {
  return (
    <g transform={`rotate(${angle} ${x + 21} ${y + 30})`}>
      <rect
        x={x}
        y={y}
        width={42}
        height={60}
        rx={6}
        fill="var(--il-surface)"
        filter={filter}
        {...(faceUp ? INK : LINE)}
      />
      {faceUp ? (
        <Glyph icon={Spade} x={x + 10} y={y + 19} size={22} color="var(--il-stroke)" />
      ) : (
        <rect
          x={x + 6}
          y={y + 6}
          width={30}
          height={48}
          rx={3}
          fill="var(--il-fill-soft)"
          strokeDasharray="2 3"
          {...LINE}
        />
      )}
    </g>
  );
}

/** Ficha de póker vista de frente. */
function Chip({ cx, cy, r, accent }: { cx: number; cy: number; r: number; accent?: boolean }) {
  return (
    <>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={accent ? 'var(--il-accent)' : 'var(--il-surface)'}
        {...(accent ? ACCENT : INK)}
      />
      <circle
        cx={cx}
        cy={cy}
        r={r * 0.66}
        fill="none"
        stroke={accent ? 'var(--il-on-accent)' : 'var(--il-line)'}
        strokeWidth={2}
        strokeDasharray="3 3"
        vectorEffect="non-scaling-stroke"
      />
    </>
  );
}

/** Histórico: el montón de torneos jugados, con la ficha del ganador encima. */
function History({ shadow }: { shadow: string }) {
  return (
    <>
      <Card x={42} y={30} angle={-12} />
      <Card x={60} y={26} angle={-2} />
      <Card x={76} y={24} angle={9} faceUp filter={`url(#${shadow})`} />
      <Chip cx={116} cy={86} r={13} accent />
    </>
  );
}

/** Estadísticas: tres montones de fichas como un podio; el del medio, el ganador. */
function Stats() {
  const stack = (x: number, count: number, accent?: boolean) =>
    Array.from({ length: count }, (_, i) => (
      <g key={i}>
        <rect
          x={x}
          y={92 - i * 9}
          width={30}
          height={8}
          rx={4}
          fill={accent ? 'var(--il-accent)' : 'var(--il-surface)'}
          {...(accent ? ACCENT : INK)}
        />
        <path
          d={`M${x + 8} ${92 - i * 9}v8M${x + 22} ${92 - i * 9}v8`}
          fill="none"
          stroke={accent ? 'var(--il-on-accent)' : 'var(--il-line)'}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      </g>
    ));
  return (
    <>
      {stack(28, 4)}
      {stack(65, 7, true)}
      {stack(102, 3)}
      <path d="M12 100.5h136" fill="none" {...LINE} />
    </>
  );
}

/** Cierre: las predicciones de los demás, boca abajo y con candado hasta que se cierra. */
function Closing({ shadow }: { shadow: string }) {
  return (
    <>
      <Card x={30} y={30} angle={-8} />
      <Card x={88} y={30} angle={8} />
      <rect
        x={58}
        y={50}
        width={44}
        height={38}
        rx={7}
        fill="var(--il-surface)"
        filter={`url(#${shadow})`}
        {...INK}
      />
      <path d="M68 50v-8a12 12 0 0 1 24 0v8" fill="none" strokeLinecap="round" {...INK} />
      <circle cx={80} cy={66} r={4.5} fill="var(--il-accent)" />
      <rect x={78.5} y={68} width={3} height={9} rx={1.5} fill="var(--il-accent)" />
    </>
  );
}

const DRAWINGS: Record<EmptyIllustrationKind, (props: { shadow: string }) => ReactNode> = {
  league: League,
  ranking: Ranking,
  history: History,
  stats: Stats,
  closing: Closing,
};

/** Dibujo de un estado vacío: qué saldrá aquí, sin texto. Es decorativo; el texto lo explica. */
export default function EmptyIllustration({
  kind,
  className = '',
}: {
  kind: EmptyIllustrationKind;
  className?: string;
}) {
  // Id propio por dibujo: dos iguales en la misma página no se pisan la sombra.
  const shadow = `il-shadow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const Drawing = DRAWINGS[kind];
  return (
    <svg
      viewBox="0 0 160 112"
      className={`empty-il ${className}`.trim()}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <filter id={shadow} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow
            dx="0"
            dy="3"
            stdDeviation="3.5"
            floodColor="var(--il-shadow-c)"
            floodOpacity="var(--il-shadow-o)"
          />
        </filter>
      </defs>
      <Drawing shadow={shadow} />
    </svg>
  );
}
