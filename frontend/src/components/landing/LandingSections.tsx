import { Link } from 'react-router-dom';
import LandingLiveDemo from './LandingLiveDemo';
import MarkerHeading from './MarkerHeading';
import Reveal from './Reveal';
import { revealStyle } from './motion';
import { LANDING_COPY, type FaqEntry } from '../../seo/pages';
import { SIGNUP_TO_CREATE_LEAGUE } from '../../utils/authRoutes';
import { useAuthLinkState } from './authOverlay';

/** Bloques que comparten la portada y las páginas de contenido. */

interface TrySectionProps {
  /** Liga de la demo con la que abre; sin ella, la de siempre. */
  league?: string;
  id?: string;
}

/** «Pruébala aquí mismo»: la demo de verdad dentro de un móvil, con el texto al lado. */
export function TrySection({ league, id }: TrySectionProps) {
  const href = league ? `/demo?liga=${league}` : '/demo';
  return (
    <section id={id} className="landing-try" aria-labelledby="landing-try-title">
      <div className="landing-try__copy">
        <MarkerHeading id="landing-try-title" text={LANDING_COPY.demoTitle} className="fam-h2" />
        <p className="fam-lede">{LANDING_COPY.demoText}</p>
        <Link to={href} className="fam-btn fam-btn--lg landing-try__btn">
          Abrir la demo a pantalla completa
        </Link>
      </div>
      <Reveal
        style={revealStyle({ '--from-y': '40px', '--dur': '0.7s' })}
        className="fam-hero__demo reveal-no-fade"
      >
        <LandingLiveDemo league={league} />
      </Reveal>
    </section>
  );
}

/** Preguntas frecuentes plegables. */
export function LandingFaq({ faq }: { faq: readonly FaqEntry[] }) {
  return (
    <section className="landing-faq" aria-labelledby="landing-faq-title">
      <h2 id="landing-faq-title" className="fam-h2 landing-faq__title">
        Preguntas frecuentes
      </h2>
      <div className="landing-faq__list">
        {faq.map((entry) => (
          <details key={entry.question} className="landing-faq__item">
            <summary>
              <span>{entry.question}</span>
              <svg
                className="landing-faq__icon"
                width="18"
                height="18"
                viewBox="0 0 18 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M9 3v12M3 9h12" />
              </svg>
            </summary>
            <p>{entry.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** Última llamada a crear la liga. */
export function ClosingCta({ demoHref = '/demo' }: { demoHref?: string }) {
  const authState = useAuthLinkState();
  return (
    <Reveal
      as="section"
      aria-labelledby="landing-final-cta"
      className="landing-poster mt-16 px-6 py-8 sm:px-10 sm:py-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="flex flex-col gap-3">
        <h2 id="landing-final-cta" className="fam-h2">
          {LANDING_COPY.closingTitle} <span className="fam-mark">{LANDING_COPY.closingMarked}</span>
        </h2>
        <p className="fam-lede">{LANDING_COPY.closing}</p>
      </div>
      <div className="landing-final__actions flex flex-wrap gap-3 lg:shrink-0">
        <Link
          to={SIGNUP_TO_CREATE_LEAGUE}
          state={authState}
          className="fam-btn fam-btn--ink fam-btn--lg"
        >
          Crear mi liga gratis
        </Link>
        <Link to={demoHref} className="fam-btn fam-btn--lg">
          Probar la demo
        </Link>
      </div>
    </Reveal>
  );
}
