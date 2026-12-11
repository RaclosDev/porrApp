import { Link } from 'react-router-dom';
import LandingHero, { LANDING_PAGE_CLASS } from '../components/landing/LandingHero';
import LandingLiveDemo from '../components/landing/LandingLiveDemo';
import MarkerHeading from '../components/landing/MarkerHeading';
import ExampleFixture from '../components/landing/ExampleFixture';
import NetLine from '../components/landing/NetLine';
import Reveal from '../components/landing/Reveal';
import { revealStyle } from '../components/landing/motion';
import SiteFooter from '../components/landing/SiteFooter';
import { HOME_FAQ, LANDING_COPY } from '../seo/pages';
import { SIGNUP_TO_CREATE_LEAGUE } from '../utils/authRoutes';

const SPORT_GROUPS = (['football', 'more'] as const).map((group) => ({
  group,
  title: LANDING_COPY.sportGroups[group],
  sports: LANDING_COPY.sports.filter((sport) => sport.group === group),
}));

/** Flecha de las filas de deportes y de los enlaces: avanza un poco al pasar el puntero. */
function Arrow() {
  return (
    <svg
      className="landing-arrow"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 10h12M11 5l5 5-5 5" />
    </svg>
  );
}

/**
 * Portada para quien aún no ha entrado: el titular sobre un muro de partidos, la tarjeta de un partido
 * para probarla, cómo se juega, la demo en un móvil, los deportes en dos índices con los formatos de
 * liga, las preguntas frecuentes y una última llamada a crear la liga. Los cromos de la liga pública
 * viven en la página del Mundial.
 */
export default function Landing() {
  return (
    <div className={LANDING_PAGE_CLASS}>
      <LandingHero />

      <section className="landing-anatomy" aria-labelledby="landing-anatomy-title">
        <p className="landing-eyebrow">{LANDING_COPY.anatomyEyebrow}</p>
        <MarkerHeading
          id="landing-anatomy-title"
          text={LANDING_COPY.anatomyTitle}
          className="fam-h2"
        />
        <div className="landing-anatomy__grid">
          {[LANDING_COPY.anatomyNotes.slice(0, 2), LANDING_COPY.anatomyNotes.slice(2)].map(
            (notes, side) => (
              <Reveal
                key={side}
                as="ul"
                group
                className={`landing-anatomy__notes landing-anatomy__notes--${side ? 'right' : 'left'}`}
              >
                {notes.map((note, index) => (
                  <li
                    key={note.title}
                    className="reveal"
                    style={revealStyle({ '--i': index, '--from-y': '16px' })}
                  >
                    <strong>{note.title}</strong>
                    <span>{note.text}</span>
                  </li>
                ))}
              </Reveal>
            ),
          )}
          <Reveal
            as="figure"
            className="landing-anatomy__card"
            style={revealStyle({ '--from-y': '24px' })}
          >
            <div className="paper-panel landing-anatomy__panel">
              <ExampleFixture />
            </div>
            <figcaption>{LANDING_COPY.anatomyCardNote}</figcaption>
          </Reveal>
        </div>
      </section>

      <NetLine />

      <section id="como-se-juega" className="landing-steps">
        <MarkerHeading text={LANDING_COPY.stepsTitle} className="fam-h2 landing-steps__title" />
        <Reveal as="ol" group className="landing-steps__list" aria-label="Pasos para jugar">
          {LANDING_COPY.steps.map((step, index) => (
            <li
              key={step.title}
              style={revealStyle({ '--i': index, '--from-y': '16px' })}
              className="reveal landing-step"
            >
              <span className="landing-step__num" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <h3 className="landing-step__title">{step.title}</h3>
                <p className="landing-step__text">{step.text}</p>
              </div>
            </li>
          ))}
        </Reveal>
      </section>

      <NetLine />

      <section id="pruebalo" className="landing-try" aria-labelledby="landing-try-title">
        <div className="landing-try__copy">
          <MarkerHeading id="landing-try-title" text={LANDING_COPY.demoTitle} className="fam-h2" />
          <p className="fam-lede">{LANDING_COPY.demoText}</p>
          <Link to="/demo" className="fam-btn fam-btn--lg landing-try__btn">
            Abrir la demo a pantalla completa
          </Link>
        </div>
        <Reveal
          style={revealStyle({ '--from-y': '40px', '--dur': '0.7s' })}
          className="fam-hero__demo reveal-no-fade"
        >
          <LandingLiveDemo />
        </Reveal>
      </section>

      <NetLine />

      <section id="deportes" aria-labelledby="deportes-title">
        <MarkerHeading id="deportes-title" text={LANDING_COPY.formatsTitle} className="fam-h2" />
        <div className="landing-sports">
          {SPORT_GROUPS.map(({ group, title, sports }) => (
            <Reveal key={group} className="landing-sports__group">
              <h3 id={`deportes-${group}`} className="landing-sports__label">
                {title}
              </h3>
              <ul className="landing-sport-list" aria-labelledby={`deportes-${group}`}>
                {sports.map((sport) => (
                  <li key={sport.path}>
                    <Link to={sport.path} className="landing-sport-row">
                      <span className="landing-sport-name">{sport.name}</span>
                      <span className="landing-sport-text">{sport.text}</span>
                      <Arrow />
                    </Link>
                  </li>
                ))}
              </ul>
            </Reveal>
          ))}
        </div>

        <div className="landing-play">
          <h3 className="landing-play__title">{LANDING_COPY.formatsPlayTitle}</h3>
          <Reveal as="ol" group className="landing-play__list" aria-label="Formatos de liga">
            {LANDING_COPY.formatsPlay.map((format, index) => (
              <li
                key={format.title}
                className="reveal landing-play__item"
                style={revealStyle({ '--i': index, '--from-y': '16px' })}
              >
                <h4>{format.title}</h4>
                <p>{format.text}</p>
              </li>
            ))}
          </Reveal>
          <Link to="/demo" className="landing-more">
            Ver un cuadro de ejemplo
            <Arrow />
          </Link>
        </div>
      </section>

      <NetLine />

      <section className="landing-faq" aria-labelledby="landing-faq-title">
        <h2 id="landing-faq-title" className="fam-h2 landing-faq__title">
          Preguntas frecuentes
        </h2>
        <div className="landing-faq__list">
          {HOME_FAQ.map((entry) => (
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

      <Reveal
        as="section"
        aria-labelledby="landing-final-cta"
        className="landing-poster mt-16 px-6 py-8 sm:px-10 sm:py-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex flex-col gap-3">
          <h2 id="landing-final-cta" className="fam-h2">
            {LANDING_COPY.closingTitle}{' '}
            <span className="fam-mark">{LANDING_COPY.closingMarked}</span>
          </h2>
          <p className="fam-lede">{LANDING_COPY.closing}</p>
        </div>
        <div className="flex flex-wrap gap-3 lg:shrink-0">
          <Link to={SIGNUP_TO_CREATE_LEAGUE} className="fam-btn fam-btn--ink fam-btn--lg">
            Crear mi liga gratis
          </Link>
          <Link to="/demo" className="fam-btn fam-btn--lg">
            Probar la demo
          </Link>
        </div>
      </Reveal>

      <SiteFooter />
    </div>
  );
}
