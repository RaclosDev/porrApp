import { Gamepad2, HandFist, RugbyBall, Trophy, type LucideProps } from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import type { SportChoice } from './leagueDraft';

type IconProps = Omit<LucideProps, 'ref'>;

/** Trazo de lucide: así los dibujos propios casan con los de la librería. */
function Drawn({
  size = 24,
  strokeWidth = 2,
  children,
  ...rest
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

/*
 * Balones y pelota: geometría de Tabler Icons (MIT, © Paweł Kuna), en la misma rejilla de 24 y con el
 * mismo trazo que lucide.
 */
const FootballIcon = (props: IconProps) => (
  <Drawn {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="m12 7 4.76 3.45L15 16H9l-1.76-5.55z" />
    <path d="M12 7V3M15 16l2.5 3M16.76 10.45l3.74-1.45M9 16l-2.5 3M7.24 10.45 3.5 9" />
  </Drawn>
);

const BasketballIcon = (props: IconProps) => (
  <Drawn {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="m5.65 5.65 12.7 12.7M5.65 18.35l12.7-12.7M12 3a9 9 0 0 0 9 9M3 12a9 9 0 0 1 9 9" />
  </Drawn>
);

const TennisIcon = (props: IconProps) => (
  <Drawn {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M6 5.3a9 9 0 0 1 0 13.4M18 5.3a9 9 0 0 0 0 13.4" />
  </Drawn>
);

/** Bandera a cuadros de la llegada. */
const FormulaOneIcon = (props: IconProps) => (
  <Drawn {...props}>
    <path d="M4 22V3" />
    <path d="M4 3h16v12H4" />
    <path
      d="M4 3h4v4H4zM12 3h4v4h-4zM8 7h4v4H8zM16 7h4v4h-4zM4 11h4v4H4zM12 11h4v4h-4z"
      fill="currentColor"
      strokeWidth={0}
    />
  </Drawn>
);

const ICONS: Record<SportChoice, ComponentType<IconProps>> = {
  FOOTBALL: FootballIcon,
  BASKETBALL: BasketballIcon,
  TENNIS: TennisIcon,
  FORMULA_1: FormulaOneIcon,
  AMERICAN_FOOTBALL: (props) => <RugbyBall {...props} />,
  MMA: (props) => <HandFist {...props} />,
  LEAGUE_OF_LEGENDS: (props) => <Gamepad2 {...props} />,
  OTHER: (props) => <Trophy {...props} />,
};

/** Icono del deporte, decorativo: el nombre ya va escrito al lado. */
export default function SportIcon({ sport, ...props }: { sport: SportChoice } & IconProps) {
  const Icon = ICONS[sport];
  return <Icon aria-hidden="true" focusable="false" {...props} />;
}
