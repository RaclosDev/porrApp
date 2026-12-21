import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import SupportDialog from '../LazySupportDialog';
import { useActiveLeague, useSession } from '../../context/leagueData';
import { fetchPokerHistory } from '../../services/endpoints/poker';
import { queryKeys } from '../../services/queryKeys';
import { isAndroidApp } from '../../services/androidApp';

const svgProps = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/** Caña con espuma: «invítanos a una caña». */
export function BeerIcon({ size = 20 }: { size?: number }) {
  return (
    <svg {...svgProps} width={size} height={size}>
      <path d="M6 8h9v11a1.5 1.5 0 0 1-1.5 1.5h-6A1.5 1.5 0 0 1 6 19z" />
      <path d="M15 10.5h1.5a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H15" />
      <path d="M6 8a2 2 0 0 1 1.5-3.3A2.5 2.5 0 0 1 12 4a2.2 2.2 0 0 1 3 1.8A1.6 1.6 0 0 1 15 8" />
      <path d="M9 12v5M12 12v5" />
    </svg>
  );
}

/** El crupier de la mesa, de busto: cabeza calva, ojos, sonrisa y su pajarita roja sobre el chaleco verde. */
function CrupierFaceIcon() {
  return (
    <span className="header-crupier-face">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path
          d="M5 41c0-6 5-10 15-10s15 4 15 10z"
          fill="#fbeeda"
          stroke="#2a160b"
          strokeWidth="2"
        />
        <path d="M14 41l1.5-9h9L26 41z" fill="#2c7a3f" />
        <circle cx="20" cy="17.5" r="13" fill="#f9cd8d" stroke="#2a160b" strokeWidth="2" />
        <ellipse cx="15.2" cy="16" rx="1.5" ry="2.5" fill="#1c120b" />
        <ellipse cx="24.8" cy="16" rx="1.5" ry="2.5" fill="#1c120b" />
        <circle cx="11.6" cy="21" r="1.9" fill="#f49a93" />
        <circle cx="28.4" cy="21" r="1.9" fill="#f49a93" />
        <path
          d="M17.2 22.2q2.8 2.6 5.6 0"
          fill="none"
          stroke="#5a1f1a"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M20 32.6l-6.2-3.2v6.4zM20 32.6l6.2-3.2v6.4z"
          fill="#d93a2b"
          stroke="#2a160b"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="20" cy="32.6" r="1.9" fill="#d93a2b" stroke="#2a160b" strokeWidth="1.4" />
      </svg>
    </span>
  );
}

/**
 * Botón de apoyo de la barra. En una liga de póker abre la propina del crupier con lo que
 * sobró del último torneo; en el resto, el diálogo de apoyo de siempre.
 */
export default function HeaderSupportButton() {
  const [open, setOpen] = useState(false);
  const { activeGroupId } = useSession();
  const { leagueKind } = useActiveLeague();
  const pokerId = leagueKind === 'poker' && activeGroupId ? activeGroupId : null;
  const history = useQuery({
    queryKey: queryKeys.pokerHistory(pokerId ?? ''),
    queryFn: () => fetchPokerHistory(pokerId ?? ''),
    enabled: open && pokerId !== null,
  });
  const label = pokerId ? 'Propina para el crupier' : 'Invítanos a una caña';
  // En la app de Google Play no se aceptan pagos fuera de su sistema de cobro.
  if (isAndroidApp()) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          // La escena del crupier vive en los estilos del póker, que fuera de sus páginas aún no se han cargado.
          if (pokerId) void import('../../styles/poker.css');
          setOpen(true);
        }}
        title={label}
        aria-label={label}
        className="glass-btn header-icon-btn header-theme-btn"
      >
        {pokerId ? <CrupierFaceIcon /> : <BeerIcon />}
      </button>
      {pokerId ? (
        <SupportDialog
          variant="tip"
          open={open}
          onClose={() => setOpen(false)}
          leftoverCents={history.data?.[0]?.leftoverCents}
        />
      ) : (
        <SupportDialog open={open} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
