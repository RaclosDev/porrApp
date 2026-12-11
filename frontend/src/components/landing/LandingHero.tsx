import { Link } from 'react-router-dom';
import MarkerHeading from './MarkerHeading';
import MatchWall from './MatchWall';
import Reveal from './Reveal';
import { LANDING_COPY } from '../../seo/pages';
import { SIGNUP_TO_CREATE_LEAGUE } from '../../utils/authRoutes';

/** Contenedor de la portada: lo comparten la página y su primera pantalla prerenderizada. */
export const LANDING_PAGE_CLASS = 'landing-page fam fam-container pb-15';

/**
 * Primera pantalla de la portada: el titular sobre un muro de tarjetas de partido que pasa despacio,
 * la entradilla y los botones. La build la pinta también en el HTML de `/` (vite/seoPrerender.ts)
 * para que se vea antes de que llegue el JS.
 */
export default function LandingHero() {
  return (
    <section className="fam-hero landing-muro">
      <MatchWall />
      <div className="landing-muro__copy">
        <MarkerHeading
          as="h1"
          onLoad
          text={LANDING_COPY.h1}
          marked={LANDING_COPY.h1Marked}
          className="fam-h1"
        />
        {/* Sin fundido: es el elemento más grande de la primera pantalla (LCP) y debe pintarse ya. */}
        <p className="fam-lede">{LANDING_COPY.lede}</p>
        <Reveal onLoad className="landing-muro__cta">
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
        </Reveal>
      </div>
      <p className="landing-muro__note">{LANDING_COPY.wallNote}</p>
    </section>
  );
}
