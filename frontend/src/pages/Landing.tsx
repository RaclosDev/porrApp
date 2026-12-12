import { Link } from 'react-router-dom';
import LandingHero from '../components/landing/LandingHero';
import { LANDING_PAGE_CLASS } from '../components/landing/pageClass';
import { ClosingCta, LandingFaq, TrySection } from '../components/landing/LandingSections';
import MarkerHeading from '../components/landing/MarkerHeading';
import ExampleFixture from '../components/landing/ExampleFixture';
import NetLine from '../components/landing/NetLine';
import Reveal from '../components/landing/Reveal';
import { revealStyle } from '../components/landing/motion';
import ScrollArrow from '../components/landing/ScrollArrow';
import SiteFooter from '../components/landing/SiteFooter';
import { HOME_FAQ, LANDING_COPY } from '../seo/pages';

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
      <ScrollArrow sections=".landing-page > section:not(.landing-muro)" />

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

      <TrySection id="pruebalo" />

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

      <LandingFaq faq={HOME_FAQ} />

      <ClosingCta />

      <SiteFooter />
    </div>
  );
}
