import { Link } from 'react-router-dom';
import LandingLiveDemo from './LandingLiveDemo';
import MarkerHeading from './MarkerHeading';
import Reveal from './Reveal';
import { revealStyle } from './motion';
import { LANDING_COPY } from '../../seo/pages';
import { SIGNUP_TO_CREATE_LEAGUE } from '../../utils/authRoutes';

/** Contenedor de la portada: lo comparten la página y su primera pantalla prerenderizada. */
export const LANDING_PAGE_CLASS = 'landing-page fam fam-container pb-15';

/**
 * Primera pantalla de la portada: titular, entradilla, botones y la demo en un móvil. La build la
 * pinta también en el HTML de `/` (vite/seoPrerender.ts) para que se vea antes de que llegue el JS.
 */
export default function LandingHero() {
  return (
    <section className="fam-hero">
      <div className="flex flex-col gap-6">
        <MarkerHeading
          as="h1"
          onLoad
          text={LANDING_COPY.h1}
          marked={LANDING_COPY.h1Marked}
          className="fam-h1"
        />
        {/* Sin fundido: es el elemento más grande de la primera pantalla (LCP) y debe pintarse ya. */}
        <p className="fam-lede">{LANDING_COPY.lede}</p>
        <Reveal onLoad className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-3">
            <Link
              id="btn-hero-login"
              to={SIGNUP_TO_CREATE_LEAGUE}
              className="fam-btn fam-btn--ink fam-btn--lg"
            >
              Crear mi liga gratis
            </Link>
            <Link to="/demo" className="fam-btn fam-btn--lg">
              Probar la demo
            </Link>
          </div>
        </Reveal>
      </div>
      <Reveal
        onLoad
        id="pruebalo"
        style={revealStyle({ '--from-y': '40px', '--dur': '0.7s' })}
        className="fam-hero__demo reveal-no-fade"
      >
        <LandingLiveDemo />
      </Reveal>
    </section>
  );
}
