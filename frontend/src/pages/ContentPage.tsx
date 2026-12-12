import { Link } from 'react-router-dom';
import FeaturedLeagueAlbum from '../components/landing/FeaturedLeagueAlbum';
import { WallHero } from '../components/landing/LandingHero';
import { LANDING_PAGE_CLASS } from '../components/landing/pageClass';
import { ClosingCta, LandingFaq, TrySection } from '../components/landing/LandingSections';
import NetLine from '../components/landing/NetLine';
import Reveal from '../components/landing/Reveal';
import ScoreboardDemo from '../components/landing/ScoreboardDemo';
import SiteFooter from '../components/landing/SiteFooter';
import type { ContentPage as ContentPageData } from '../seo/pages';

interface ContentPageProps {
  page: ContentPageData;
}

/** Segundo botón del titular: la descarga, la hoja de puntos de prueba o la demo. */
function SecondaryAction({ page, demoHref }: { page: ContentPageData; demoHref: string }) {
  if (page.download)
    return (
      <a href={page.download.href} download className="fam-btn fam-btn--lg">
        {page.download.label}
      </a>
    );
  if (page.scoreboardDemo)
    return (
      <a href="#demo" className="fam-btn fam-btn--lg">
        Probar la hoja de puntos
      </a>
    );
  return (
    <Link to={demoHref} className="fam-btn fam-btn--lg">
      Probar la demo
    </Link>
  );
}

/**
 * Página pública de contenido (cómo funciona, porra de LaLiga...), con la misma voz que la portada:
 * el titular sobre el muro de partidos (con la competición de la página en la fila de arriba), el
 * texto en una columna de lectura con cada apartado junto a su título, la demo de verdad en un móvil,
 * las preguntas frecuentes y la última llamada. Su texto sale de seo/pages.ts, el mismo que lleva su
 * HTML prerenderizado.
 */
export default function ContentPage({ page }: ContentPageProps) {
  const demoHref = page.demoLeague ? `/demo?liga=${page.demoLeague}` : '/demo';

  return (
    <div className={LANDING_PAGE_CLASS}>
      <WallHero
        h1={page.h1}
        marked={page.h1Marked}
        lede={page.lede}
        lead={page.wall}
        primary="Crear mi liga"
        secondary={<SecondaryAction page={page} demoHref={demoHref} />}
        compact
      />

      <div className="content-read">
        {page.sections.map((section) => (
          <Reveal as="section" key={section.heading} className="content-read__item">
            <h2 className="content-read__title">{section.heading}</h2>
            <div className="content-read__text">
              {section.paragraphs.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </div>
          </Reveal>
        ))}
      </div>

      {page.scoreboardDemo ? <ScoreboardDemo /> : null}

      {page.featuredLeague ? <FeaturedLeagueAlbum /> : null}

      {page.scoreboardDemo ? null : (
        <>
          <NetLine />
          <TrySection league={page.demoLeague} />
        </>
      )}

      {page.faq ? (
        <>
          <NetLine />
          <LandingFaq faq={page.faq} />
        </>
      ) : null}

      <ClosingCta demoHref={demoHref} />

      <SiteFooter current={page.path} />
    </div>
  );
}
