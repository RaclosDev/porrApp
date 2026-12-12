import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import MarkerHeading from './MarkerHeading';
import MatchWall from './MatchWall';
import Reveal from './Reveal';
import { DESKTOP_ROWS, wallKeys, wallNote, type WallKey } from './matchWallData';
import { LANDING_COPY } from '../../seo/pages';
import { SIGNUP_TO_CREATE_LEAGUE } from '../../utils/authRoutes';
import { useAuthLinkState } from './authOverlay';

interface WallHeroProps {
  h1: string;
  marked?: string;
  lede: string;
  /** Competición de la página, en la fila de arriba del muro. */
  lead?: WallKey;
  /** Texto del botón principal, que lleva a crear la liga. */
  primary: string;
  /** Segundo botón: la demo, una descarga… */
  secondary: ReactNode;
  /** Primera pantalla más baja, para las páginas de lectura. */
  compact?: boolean;
  primaryId?: string;
}

/**
 * Primera pantalla con el titular sobre un muro de tarjetas de partido que pasa despacio, la
 * entradilla y los botones. La usan la portada y las páginas de contenido.
 */
export function WallHero({
  h1,
  marked,
  lede,
  lead,
  primary,
  secondary,
  compact = false,
  primaryId,
}: WallHeroProps) {
  const keys = wallKeys(lead);
  const authState = useAuthLinkState();
  return (
    <section className={`fam-hero landing-muro${compact ? ' landing-muro--compact' : ''}`}>
      <MatchWall lead={lead} />
      <div className="landing-muro__copy">
        <MarkerHeading as="h1" onLoad text={h1} marked={marked} className="fam-h1" />
        {/* Sin fundido: es el elemento más grande de la primera pantalla (LCP) y debe pintarse ya. */}
        <p className="fam-lede">{lede}</p>
        <Reveal onLoad className="landing-muro__cta">
          <Link
            id={primaryId}
            to={SIGNUP_TO_CREATE_LEAGUE}
            state={authState}
            className="fam-btn fam-btn--ink fam-btn--lg"
          >
            {primary}
          </Link>
          {secondary}
        </Reveal>
      </div>
      {/* El móvil lleva una fila más que el ordenador: cada uno nombra las que enseña. */}
      <p className="landing-muro__note">
        <span className="landing-muro__note-wide">{wallNote(keys.slice(0, DESKTOP_ROWS))}</span>
        <span className="landing-muro__note-narrow">{wallNote(keys)}</span>
      </p>
    </section>
  );
}

/**
 * Primera pantalla de la portada. La build la pinta también en el HTML de `/` (vite/seoPrerender.ts)
 * para que se vea antes de que llegue el JS.
 */
export default function LandingHero() {
  return (
    <WallHero
      h1={LANDING_COPY.h1}
      marked={LANDING_COPY.h1Marked}
      lede={LANDING_COPY.lede}
      primary="Crear mi liga gratis"
      primaryId="btn-hero-login"
      secondary={
        <Link to="/demo" className="fam-btn fam-btn--lg">
          Probar la demo
        </Link>
      }
    />
  );
}
